const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { provefarma } = require('../config/env');

const SESSION_PATH = path.join(__dirname, '..', '..', 'data', 'sessions', 'provefarma.json');
const IMG_MEDICAMENTOS_DIR = path.join(__dirname, '..', '..', 'public', 'img', 'medicamentos');

const CONTEXT_OPTIONS = {
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  locale: 'es-CL',
  timezoneId: 'America/Santiago',
  viewport: { width: 1366, height: 768 },
};

/**
 * Inicia Playwright con navegador visible, camuflaje anti-bots y contexto de Chile,
 * completa el login de Provefarma y guarda cookies + localStorage en data/sessions/provefarma.json.
 */
async function iniciarSesionProvefarma() {
  if (!provefarma.url || !provefarma.user || !provefarma.pass) {
    throw new Error('Faltan PROVEFARMA_URL, PROVEFARMA_USER o PROVEFARMA_PASS en el archivo .env');
  }

  const browser = await chromium.launch({
    headless: false,
    args: ['--disable-blink-features=AutomationControlled'],
  });

  const context = await browser.newContext(CONTEXT_OPTIONS);
  const page = await context.newPage();

  // Ocultar propiedad webdriver para reforzar el camuflaje anti-bots
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
  });

  await page.goto(provefarma.url, { waitUntil: 'domcontentloaded' });

  // Localizadores semánticos / por atributo para los inputs de usuario y contraseña
  const inputUsuario = page
    .locator(
      'input[type="email"], input[type="text"][placeholder*="usuario" i], input[type="text"][placeholder*="correo" i], input[type="text"][placeholder*="email" i], input[name*="user" i], input[name*="email" i], input[type="text"]'
    )
    .first();
  const inputPassword = page.locator('input[type="password"]').first();
  const botonIngreso = page
    .locator(
      'button[type="submit"], input[type="submit"], button:has-text("Ingresar"), button:has-text("Iniciar"), button:has-text("Entrar"), button:has-text("Login")'
    )
    .first();

  // Esperar con promesa a que ambos inputs existan y sean visibles
  await Promise.all([
    inputUsuario.waitFor({ state: 'visible', timeout: 30000 }),
    inputPassword.waitFor({ state: 'visible', timeout: 30000 }),
  ]);

  await inputUsuario.fill(provefarma.user);
  await inputPassword.fill(provefarma.pass);
  await botonIngreso.click();

  // Esperar a que cargue un elemento propio del catálogo autenticado (fuera del login)
  const elementoCatalogo = page
    .locator(
      'input[type="search"], [placeholder*="buscar" i], [class*="catalog" i], [class*="product" i], [data-aura-rendered-by] nav, a[href*="logout" i], button:has-text("Cerrar sesión")'
    )
    .first();
  await elementoCatalogo.waitFor({ state: 'visible', timeout: 45000 });

  // Asegurar que exista data/sessions/ y guardar cookies + localStorage (LWR) en un solo JSON
  fs.mkdirSync(path.dirname(SESSION_PATH), { recursive: true });
  await context.storageState({ path: SESSION_PATH });

  return { browser, context, page };
}

/**
 * Verifica si existe una sesión guardada y si la cookie `sid` sigue vigente.
 */
function sesionEsValida() {
  if (!fs.existsSync(SESSION_PATH)) {
    return false;
  }

  try {
    const raw = fs.readFileSync(SESSION_PATH, 'utf8');
    const sessionData = JSON.parse(raw);
    const cookies = Array.isArray(sessionData.cookies) ? sessionData.cookies : [];

    const sidCookie = cookies.find((c) => c.name === 'sid');
    if (!sidCookie) {
      return false;
    }

    // expires === -1 indica cookie de sesión; si tiene timestamp, verificar contra la hora actual (en segundos)
    if (typeof sidCookie.expires === 'number' && sidCookie.expires > 0) {
      const ahoraSegundos = Date.now() / 1000;
      if (sidCookie.expires <= ahoraSegundos) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Devuelve { browser, context } autenticado reutilizando data/sessions/provefarma.json.
 * Si no existe el archivo o la cookie `sid` caducó, ejecuta iniciarSesionProvefarma().
 */
async function obtenerContextoAutenticado() {
  if (!sesionEsValida()) {
    const { browser, context } = await iniciarSesionProvefarma();
    return { browser, context };
  }

  const browser = await chromium.launch({
    headless: false,
    args: ['--disable-blink-features=AutomationControlled'],
  });

  const context = await browser.newContext({
    ...CONTEXT_OPTIONS,
    storageState: SESSION_PATH,
  });

  return { browser, context };
}

/**
 * Normaliza un objeto de producto crudo proveniente de Salesforce LWR.
 */
function normalizarProductoProvefarma(rawProduct, precioLista = null) {
  const fields = rawProduct.fields || {};
  const rawImg = rawProduct.defaultImage?.url;

  let imagen_url = null;
  if (rawImg) {
    imagen_url = rawImg.startsWith('http')
      ? rawImg
      : `https://b2b.provefarma.cl${rawImg.startsWith('/') ? '' : '/'}${rawImg}`;
  }

  return {
    nombre: fields.FS_Descriptor_Web__c || rawProduct.name,
    codigos_barra: fields.FS_EAN__c
      ? String(fields.FS_EAN__c).trim().split(/\s+/).filter(Boolean)
      : [],
    precio: fields.FS_Price_Promotion__c
      ? parseFloat(fields.FS_Price_Promotion__c)
      : (precioLista ?? null),
    fecha_vencimiento: fields.FS_Due_Next__c
      ? String(fields.FS_Due_Next__c).slice(0, 10)
      : null,
    imagen_url,
  };
}

/**
 * Extrae y normaliza el catálogo de una categoría de Provefarma interceptando
 * las respuestas JSON de productos y precios de Salesforce LWR.
 */
async function extraerCatalogoProvefarma(categoryUrl, maxPaginas = 50) {
  const { browser, context } = await obtenerContextoAutenticado();
  const page = await context.newPage();

  const productosMap = new Map();
  const preciosMap = new Map();

  page.on('response', async (response) => {
    if (response.status() !== 200) return;

    const url = response.url();
    try {
      if (url.includes('/commerce/webstores/') && url.includes('/products?ids=')) {
        const data = await response.json();
        if (Array.isArray(data.products)) {
          for (const prod of data.products) {
            if (prod && prod.id) {
              productosMap.set(prod.id, prod);
            }
          }
        }
      } else if (url.includes('/pricing/products')) {
        const data = await response.json();
        const items = Array.isArray(data.pricingLineItemResults)
          ? data.pricingLineItemResults
          : Array.isArray(data)
            ? data
            : [];

        for (const item of items) {
          if (item && item.productId) {
            const rawPrecio = item.unitPrice ?? item.listPrice ?? null;
            const precioNum = rawPrecio !== null && rawPrecio !== '' ? parseFloat(rawPrecio) : null;
            preciosMap.set(item.productId, Number.isNaN(precioNum) ? null : precioNum);
          }
        }
      }
    } catch {
      // Ignorar respuestas que no sean JSON válido o se cierren durante la navegación
    }
  });

  try {
    for (let paginaActual = 1; paginaActual <= maxPaginas; paginaActual++) {
      const cantidadAnterior = productosMap.size;
      const separador = categoryUrl.includes('?') ? '&' : '?';
      const urlPagina = `${categoryUrl}${separador}page=${paginaActual}`;

      try {
        await page.goto(urlPagina, { waitUntil: 'networkidle', timeout: 30000 });
      } catch (err) {
        if (!String(err.message).includes('Timeout')) {
          throw err;
        }
      }

      const delayMs = 1200 + Math.floor(Math.random() * 801);
      await page.waitForTimeout(delayMs);

      if (productosMap.size === cantidadAnterior) {
        break;
      }
    }
  } finally {
    await browser.close();
  }

  return Array.from(productosMap.values()).map((prod) =>
    normalizarProductoProvefarma(prod, preciosMap.get(prod.id) ?? null)
  );
}

/**
 * Descarga la imagen de un producto en public/img/medicamentos/<nombreArchivo>.jpg
 * si aún no existe en disco, usando el contexto autenticado de Playwright.
 */
async function descargarImagenProducto(context, imagenUrl, nombreArchivo) {
  if (!imagenUrl || !nombreArchivo) {
    return null;
  }

  fs.mkdirSync(IMG_MEDICAMENTOS_DIR, { recursive: true });

  const nombreSeguro = String(nombreArchivo)
    .trim()
    .replace(/[<>:"/\\|?*]+/g, '_')
    .slice(0, 120);

  if (!nombreSeguro) {
    return null;
  }

  const nombreFinal = `${nombreSeguro}.jpg`;
  const rutaDisco = path.join(IMG_MEDICAMENTOS_DIR, nombreFinal);
  const rutaRelativa = `/img/medicamentos/${nombreFinal}`;

  if (fs.existsSync(rutaDisco)) {
    return rutaRelativa;
  }

  try {
    const response = await context.request.get(imagenUrl);
    if (!response.ok()) {
      return null;
    }

    const buffer = await response.body();
    fs.writeFileSync(rutaDisco, buffer);
    return rutaRelativa;
  } catch {
    return null;
  }
}

module.exports = {
  iniciarSesionProvefarma,
  obtenerContextoAutenticado,
  normalizarProductoProvefarma,
  extraerCatalogoProvefarma,
  descargarImagenProducto,
  SESSION_PATH,
};
