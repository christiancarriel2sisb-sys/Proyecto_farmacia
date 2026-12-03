const fs = require('fs');
const { chromium } = require('playwright');
const {
  iniciarSesionProvefarma,
  SESSION_PATH,
} = require('./src/adapters/provefarma.adapter');

const URL_CATEGORIA =
  'https://b2b.provefarma.cl/category/medicamentos/0ZG5d000000XZAMGA4?page=1';
const URL_API_PRECIOS =
  'https://b2b.provefarma.cl/webruntime/api/services/data/v68.0/commerce/webstores/0ZE5d000000bILKGAY/pricing/products?productIds=01t5d00000DFXX8AAP&language=es-CL&asGuest=false&htmlEncode=false';

const CONTEXT_OPTIONS = {
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  locale: 'es-CL',
  timezoneId: 'America/Santiago',
  viewport: { width: 1366, height: 768 },
};

async function abrirContextoDesdeArchivo() {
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

async function ejecutarPruebas() {
  if (!fs.existsSync(SESSION_PATH)) {
    console.log('No existe sesión previa. Generando sesión inicial...');
    const { browser } = await iniciarSesionProvefarma();
    await browser.close();
  }

  let { browser, context } = await abrirContextoDesdeArchivo();

  try {
    // =========================================================================
    // PRUEBA 1 (Humo): Rehidratación sin credenciales
    // =========================================================================
    console.log('\n--- PRUEBA 1: Rehidratación sin credenciales ---');
    const page = await context.newPage();
    await page.goto(URL_CATEGORIA, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(4000);

    const urlActual = page.url();
    console.log('URL cargada:', urlActual);

    const redirigioALogin = urlActual.includes('/login');

    // =========================================================================
    // PRUEBA 3: Petición directa a la API privada (APIRequestContext)
    // =========================================================================
    console.log('\n--- PRUEBA 3: Petición directa a API de precios ---');
    let response = await context.request.get(URL_API_PRECIOS, {
      headers: {
        Referer: URL_CATEGORIA,
        Accept: 'application/json',
      },
    });

    let status = response.status();
    console.log('Status HTTP:', status);

    // =========================================================================
    // PRUEBA 4: Manejo de caducidad / sesión muerta (401, 403 o /login)
    // =========================================================================
    if (redirigioALogin || status === 401 || status === 403) {
      console.warn(
        `\n[AVISO] Sesión inválida o caducada (redirigioALogin=${redirigioALogin}, status=${status}). Renovando sesión automáticamente...`
      );
      await browser.close();

      const renovado = await iniciarSesionProvefarma();
      browser = renovado.browser;
      context = renovado.context;

      // Reintentar Prueba 1 y Prueba 3 con la sesión recién renovada
      const pageRenovada = await context.newPage();
      await pageRenovada.goto(URL_CATEGORIA, { waitUntil: 'domcontentloaded' });
      await pageRenovada.waitForTimeout(4000);
      console.log('URL tras renovar sesión:', pageRenovada.url());

      response = await context.request.get(URL_API_PRECIOS, {
        headers: {
          Referer: URL_CATEGORIA,
          Accept: 'application/json',
        },
      });
      status = response.status();
      console.log('Nuevo Status HTTP tras renovar:', status);
    }

    const bodyText = await response.text();
    try {
      const json = JSON.parse(bodyText);
      console.log('Respuesta JSON:', JSON.stringify(json, null, 2));
    } catch {
      console.log('Respuesta (no JSON):', bodyText.slice(0, 500));
    }
  } finally {
    await browser.close();
  }
}

ejecutarPruebas().catch((err) => {
  console.error('Error en test-session.js:', err);
  process.exit(1);
});
