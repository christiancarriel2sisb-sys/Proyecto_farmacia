const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const SESSIONS_DIR = path.join(__dirname, '..', '..', 'data', 'sessions');
const DEFAULT_MAX_SESSION_AGE_MS = 90 * 60 * 1000;
const BROWSER_ARGS = ['--disable-blink-features=AutomationControlled', '--disable-quic'];

const CONTEXT_OPTIONS = {
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  locale: 'es-CL',
  timezoneId: 'America/Santiago',
  viewport: { width: 1366, height: 768 },
};

/**
 * Devuelve la ruta absoluta del archivo JSON de sesión para cualquier proveedor
 * (ej. 'provefarma' -> data/sessions/provefarma.json, 'mediven' -> data/sessions/mediven.json).
 */
function obtenerRutaSesion(proveedor) {
  const nombreLimpio = String(proveedor || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');

  if (!nombreLimpio) {
    throw new Error('Debe especificar un nombre de proveedor válido para la sesión');
  }

  return path.join(SESSIONS_DIR, `${nombreLimpio}.json`);
}

/**
 * Lanza Chromium con camuflaje anti-bots, --disable-quic y configuración regional de Chile (es-CL).
 */
async function crearNavegadorBase({ headless = true, storageState = undefined } = {}) {
  const browser = await chromium.launch({
    headless,
    args: BROWSER_ARGS,
  });

  const opcionesContexto = storageState
    ? { ...CONTEXT_OPTIONS, storageState }
    : { ...CONTEXT_OPTIONS };

  const context = await browser.newContext(opcionesContexto);

  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  return { browser, context };
}

/**
 * Guarda todas las cookies y el localStorage del contexto en data/sessions/<proveedor>.json.
 */
async function guardarSesionContexto(context, proveedor) {
  const rutaSesion = obtenerRutaSesion(proveedor);
  fs.mkdirSync(path.dirname(rutaSesion), { recursive: true });
  await context.storageState({ path: rutaSesion });
  return rutaSesion;
}

/**
 * Elimina el archivo de sesión guardado de un proveedor si existe (útil al forzar re-login).
 */
function eliminarSesionGuardada(proveedor) {
  const rutaSesion = obtenerRutaSesion(proveedor);
  try {
    if (fs.existsSync(rutaSesion)) {
      fs.unlinkSync(rutaSesion);
    }
  } catch {
    // Ignorar si ya fue eliminado
  }
}

/**
 * Verifica si existe una sesión vigente para el proveedor indicado.
 * Soporta validación por antigüedad, por cookie específica (ej. 'sid') o por clave de localStorage.
 */
function sesionEsValida(
  proveedor,
  {
    cookieRequerida = null,
    localStorageKey = null,
    maxAgeMs = DEFAULT_MAX_SESSION_AGE_MS,
  } = {}
) {
  const rutaSesion = obtenerRutaSesion(proveedor);
  if (!fs.existsSync(rutaSesion)) {
    return false;
  }

  try {
    const stats = fs.statSync(rutaSesion);
    if (maxAgeMs > 0 && Date.now() - stats.mtimeMs > maxAgeMs) {
      return false;
    }

    const raw = fs.readFileSync(rutaSesion, 'utf8');
    const sessionData = JSON.parse(raw);
    const cookies = Array.isArray(sessionData.cookies) ? sessionData.cookies : [];
    const origins = Array.isArray(sessionData.origins) ? sessionData.origins : [];

    if (cookieRequerida) {
      const targetCookie = cookies.find((c) => c.name === cookieRequerida);
      if (!targetCookie) {
        return false;
      }

      if (typeof targetCookie.expires === 'number' && targetCookie.expires > 0) {
        const ahoraSegundos = Date.now() / 1000;
        if (targetCookie.expires <= ahoraSegundos) {
          return false;
        }
      }
    }

    if (localStorageKey) {
      const tieneToken = origins.some(
        (o) =>
          Array.isArray(o.localStorage) &&
          o.localStorage.some((item) => item.name === localStorageKey && Boolean(item.value))
      );
      if (!tieneToken) {
        return false;
      }
    }

    if (!cookieRequerida && !localStorageKey) {
      const tieneAlgunDato =
        cookies.length > 0 ||
        origins.some((o) => Array.isArray(o.localStorage) && o.localStorage.length > 0);
      if (!tieneAlgunDato) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Función global para obtener { browser, context } autenticado de cualquier droguería.
 * Reutiliza data/sessions/<proveedor>.json si es válida; de lo contrario ejecuta fnIniciarSesion.
 */
async function obtenerContextoAutenticado({
  proveedor,
  fnIniciarSesion,
  cookieRequerida = null,
  localStorageKey = null,
  maxAgeMs = DEFAULT_MAX_SESSION_AGE_MS,
  headless = true,
}) {
  if (typeof fnIniciarSesion !== 'function') {
    throw new Error(`Debe proporcionar fnIniciarSesion para el proveedor "${proveedor}"`);
  }

  if (!sesionEsValida(proveedor, { cookieRequerida, localStorageKey, maxAgeMs })) {
    const resultado = await fnIniciarSesion({ headless });
    if (resultado.page) {
      await resultado.page.close().catch(() => {});
    }
    return { browser: resultado.browser, context: resultado.context };
  }

  const rutaSesion = obtenerRutaSesion(proveedor);
  return crearNavegadorBase({ headless, storageState: rutaSesion });
}

module.exports = {
  BROWSER_ARGS,
  CONTEXT_OPTIONS,
  obtenerRutaSesion,
  crearNavegadorBase,
  guardarSesionContexto,
  eliminarSesionGuardada,
  sesionEsValida,
  obtenerContextoAutenticado,
};
