const { mediven } = require('../config/env');
const {
  obtenerRutaSesion,
  crearNavegadorBase,
  guardarSesionContexto,
  eliminarSesionGuardada,
  obtenerContextoAutenticado,
} = require('../services/session.service');

const PROVEEDOR_MEDIVEN = 'mediven';
const SESSION_PATH = obtenerRutaSesion(PROVEEDOR_MEDIVEN);
const URL_PEDIDOS_MEDIVEN = 'https://b2b.mediven.cl/#/Inicio?AP=Pedidos';

/**
 * Inicia sesión en el portal B2B de Mediven en segundo plano (headless: true),
 * con camuflaje anti-bots, contexto de Chile (es-CL), selección de perfil "Cliente"
 * y guarda cookies + localStorage en data/sessions/mediven.json.
 */
async function iniciarSesionMediven({ headless = true } = {}) {
  if (!mediven.url || !mediven.user || !mediven.pass) {
    throw new Error('Faltan MEDIVEN_URL, MEDIVEN_USER o MEDIVEN_PASS en el archivo .env');
  }

  const { browser, context } = await crearNavegadorBase({ headless });
  const page = await context.newPage();

  await page.goto(mediven.url, { waitUntil: 'domcontentloaded', timeout: 35000 });

  const inputUsuario = page
    .locator('input[type="text"][role="textbox"]:not([placeholder]), input[type="email"]')
    .first();
  const inputPassword = page.locator('input[type="password"]').first();
  const selectorTipo = page
    .locator('input[placeholder*="Cliente" i], [role="listbox"]')
    .first();
  const botonEntrar = page
    .locator(
      'button:has-text("INICIAR SESIÓN"), button:has-text("Entrar"), button:has-text("Ingresar"), button[type="submit"]'
    )
    .first();

  await Promise.all([
    inputUsuario.waitFor({ state: 'visible', timeout: 30000 }),
    inputPassword.waitFor({ state: 'visible', timeout: 30000 }),
    selectorTipo.waitFor({ state: 'visible', timeout: 30000 }),
    botonEntrar.waitFor({ state: 'visible', timeout: 30000 }),
  ]);

  await inputUsuario.fill(mediven.user);
  await inputPassword.fill(mediven.pass);

  await selectorTipo.click();
  await page.waitForTimeout(400);
  const opcionCliente = page
    .locator('[role="option"]:has-text("Cliente"), li.e-list-item:has-text("Cliente")')
    .first();
  await opcionCliente.waitFor({ state: 'visible', timeout: 15000 });
  await opcionCliente.click();

  await botonEntrar.click();

  await page.waitForFunction(
    () => !window.location.href.toLowerCase().includes('/login'),
    { timeout: 45000 }
  );

  await page.waitForTimeout(2500);
  await guardarSesionContexto(context, PROVEEDOR_MEDIVEN);

  return { browser, context, page };
}

/**
 * Obtiene un contexto autenticado para Mediven reutilizando session.service.js.
 */
async function obtenerContextoMediven({ headless = true } = {}) {
  return obtenerContextoAutenticado({
    proveedor: PROVEEDOR_MEDIVEN,
    fnIniciarSesion: iniciarSesionMediven,
    cookieRequerida: 'IsLogged',
    headless,
  });
}

/**
 * Normaliza un registro crudo del JSON de Mediven a la estructura estándar del modelo:
 * - Usa `Precio` (precio base sin descuento).
 * - Valida código de barra y fecha de vencimiento (YYYY-MM-DD).
 * - Sin imágenes (`imagen_local: null`).
 */
function normalizarProductoMediven(rawProduct) {
  const nombre = rawProduct.Descripcion
    ? String(rawProduct.Descripcion).trim()
    : null;

  const rawBarcode = rawProduct.Barcode ? String(rawProduct.Barcode).trim() : '';
  const barcodeInvalido =
    !rawBarcode ||
    rawBarcode === '0' ||
    rawBarcode === '-' ||
    rawBarcode.toLowerCase() === 'null' ||
    rawBarcode.toLowerCase() === 's/c';

  const codigos_barra = barcodeInvalido
    ? []
    : rawBarcode.split(/[\s,;]+/).filter(Boolean);

  // Precio base SIN descuento (rawProduct.Precio)
  const rawPrecio = rawProduct.Precio;
  const precioNum =
    rawPrecio !== null && rawPrecio !== undefined && rawPrecio !== ''
      ? parseFloat(rawPrecio)
      : null;
  const precio = Number.isNaN(precioNum) ? null : precioNum;

  let fecha_vencimiento = null;
  if (rawProduct.Fecha_Vencimiento) {
    const candidato = String(rawProduct.Fecha_Vencimiento).trim().slice(0, 10);
    if (/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(candidato)) {
      const anio = Number(candidato.slice(0, 4));
      if (anio >= 2000) {
        fecha_vencimiento = candidato;
      }
    }
  }

  return {
    nombre,
    codigos_barra,
    precio,
    fecha_vencimiento,
    imagen_local: null,
  };
}

/**
 * Navega a la vista principal autenticada de Mediven e intercepta el JSON único
 * que contiene todo el catálogo de productos.
 */
async function capturarJsonCatalogoMediven(context, timeoutMs = 60000) {
  const page = await context.newPage();

  try {
    let resolverCatalogo;
    const promesaCatalogo = new Promise((resolve) => {
      resolverCatalogo = resolve;
    });

    const timer = setTimeout(() => {
      resolverCatalogo(null);
    }, timeoutMs);

    page.on('response', async (response) => {
      if (response.status() !== 200) return;

      const url = response.url();
      const esEndpointInventario = url.includes('/api/Orders/GetOrderInventory');
      const tipoRecurso = response.request().resourceType();
      if (!esEndpointInventario && tipoRecurso !== 'xhr' && tipoRecurso !== 'fetch') {
        return;
      }

      try {
        const rawText = await response.text();
        if (!rawText || rawText[0] !== '[') return;

        const lista = JSON.parse(rawText);
        if (
          Array.isArray(lista) &&
          lista.length > 0 &&
          lista[0] &&
          typeof lista[0] === 'object' &&
          'Descripcion' in lista[0] &&
          'Precio' in lista[0]
        ) {
          clearTimeout(timer);
          resolverCatalogo(lista);
        }
      } catch {
        // Ignorar respuestas que no correspondan al JSON del inventario
      }
    });

    await page.goto(URL_PEDIDOS_MEDIVEN, { waitUntil: 'domcontentloaded', timeout: 35000 });
    // Forzar recarga si el hash ya estaba activo para asegurar el disparo de las peticiones XHR
    const resultado = await promesaCatalogo;

    const cayoEnLogin = page.url().toLowerCase().includes('/login');
    return {
      rawProductos: resultado,
      sesionInvalida: cayoEnLogin || resultado === null,
    };
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * Extrae y normaliza el catálogo completo de Mediven en una sola carga JSON.
 * Si la sesión guardada en mediven.json expiró, renueva login automáticamente.
 */
async function extraerCatalogoMediven({ headless = true } = {}) {
  let { browser, context } = await obtenerContextoMediven({ headless });

  try {
    let intento = await capturarJsonCatalogoMediven(context);

    if (intento.sesionInvalida) {
      eliminarSesionGuardada(PROVEEDOR_MEDIVEN);
      await browser.close().catch(() => {});

      const nuevo = await iniciarSesionMediven({ headless });
      await nuevo.page.close().catch(() => {});
      browser = nuevo.browser;
      context = nuevo.context;

      intento = await capturarJsonCatalogoMediven(context);
    }

    if (!Array.isArray(intento.rawProductos)) {
      throw new Error('No se pudo interceptar el JSON del catálogo de productos en Mediven');
    }

    return intento.rawProductos
      .map(normalizarProductoMediven)
      .filter((item) => Boolean(item.nombre));
  } finally {
    await browser.close().catch(() => {});
  }
}

module.exports = {
  PROVEEDOR_MEDIVEN,
  SESSION_PATH,
  URL_PEDIDOS_MEDIVEN,
  iniciarSesionMediven,
  obtenerContextoMediven,
  normalizarProductoMediven,
  extraerCatalogoMediven,
};
