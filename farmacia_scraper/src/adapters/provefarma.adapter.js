const { provefarma } = require('../config/env');
const {
  obtenerRutaSesion,
  crearNavegadorBase,
  guardarSesionContexto,
  obtenerContextoAutenticado,
} = require('../services/session.service');

const PROVEEDOR_PROVEFARMA = 'provefarma';
const SESSION_PATH = obtenerRutaSesion(PROVEEDOR_PROVEFARMA);

const URL_BASE_PROVEFARMA = 'https://b2b.provefarma.cl';
const WEBSTORE_ID_DEFAULT = '0ZE5d000000blLKGAY';
const API_VERSION = 'v68.0';
const BASE_WEBSTORE_API = `${URL_BASE_PROVEFARMA}/webruntime/api/services/data/${API_VERSION}/commerce/webstores/${WEBSTORE_ID_DEFAULT}`;
const QUERY_COMUN_LWR = 'language=es-CL&asGuest=false&htmlEncode=false';
const MAX_IDS_POR_PETICION = 20;

/**
 * Extrae el categoryId de Salesforce (ej. "0ZG5d000000XZAMGA4") desde una URL de categoría o ID directo.
 */
function extraerCategoryIdProvefarma(categoryUrlOrId) {
  const texto = String(categoryUrlOrId || '').trim();
  if (!texto) {
    throw new Error('Debe especificar la URL o el ID de la categoría de Provefarma');
  }

  const matchSalesforceId = texto.match(/\b(0ZG[a-zA-Z0-9]{12,15})\b/);
  if (matchSalesforceId) {
    return matchSalesforceId[1];
  }

  try {
    const parsed = new URL(texto);
    const segmentos = parsed.pathname.split('/').filter(Boolean);
    if (segmentos.length > 0) {
      return segmentos[segmentos.length - 1];
    }
  } catch {
    // Si no es una URL completa, asumir que ya es el ID
  }

  return texto;
}

/**
 * Inicia sesión en el portal B2B de Provefarma usando Playwright únicamente para autenticarse
 * y guarda cookies + localStorage en data/sessions/provefarma.json.
 */
async function iniciarSesionProvefarma({ headless = true } = {}) {
  if (!provefarma.url || !provefarma.user || !provefarma.pass) {
    throw new Error('Faltan PROVEFARMA_URL, PROVEFARMA_USER o PROVEFARMA_PASS en el archivo .env');
  }

  const { browser, context } = await crearNavegadorBase({ headless });
  const page = await context.newPage();

  await page.goto(provefarma.url, { waitUntil: 'domcontentloaded' });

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

  await Promise.all([
    inputUsuario.waitFor({ state: 'visible', timeout: 30000 }),
    inputPassword.waitFor({ state: 'visible', timeout: 30000 }),
  ]);

  await inputUsuario.fill(provefarma.user);
  await inputPassword.fill(provefarma.pass);
  await botonIngreso.click();

  const elementoCatalogo = page
    .locator(
      'input[type="search"], [placeholder*="buscar" i], [class*="catalog" i], [class*="product" i], [data-aura-rendered-by] nav, a[href*="logout" i], button:has-text("Cerrar sesión")'
    )
    .first();
  await elementoCatalogo.waitFor({ state: 'visible', timeout: 45000 });

  await guardarSesionContexto(context, PROVEEDOR_PROVEFARMA);

  return { browser, context, page };
}

/**
 * Obtiene un contexto autenticado para Provefarma reutilizando session.service.js.
 */
async function obtenerContextoProvefarma({ headless = true } = {}) {
  return obtenerContextoAutenticado({
    proveedor: PROVEEDOR_PROVEFARMA,
    fnIniciarSesion: iniciarSesionProvefarma,
    cookieRequerida: 'sid',
    headless,
  });
}

/**
 * Resuelve la URL real de imagen de Salesforce LWR (anteponiendo /sfsites/c para recursos CMS)
 * y descarta el ícono SVG genérico "default-product-image" cuando el producto no tiene foto.
 */
function resolverUrlImagenProvefarma(rawImg) {
  if (!rawImg || typeof rawImg !== 'string') {
    return null;
  }

  const limpia = rawImg.trim();
  if (!limpia || limpia.includes('default-product-image')) {
    return null;
  }

  if (limpia.startsWith('http')) {
    if (limpia.startsWith(`${URL_BASE_PROVEFARMA}/cms/`)) {
      return limpia.replace(
        `${URL_BASE_PROVEFARMA}/cms/`,
        `${URL_BASE_PROVEFARMA}/sfsites/c/cms/`
      );
    }
    return limpia;
  }

  if (limpia.startsWith('/cms/') || limpia.startsWith('cms/')) {
    return `${URL_BASE_PROVEFARMA}/sfsites/c${limpia.startsWith('/') ? '' : '/'}${limpia}`;
  }

  return `${URL_BASE_PROVEFARMA}${limpia.startsWith('/') ? '' : '/'}${limpia}`;
}

/**
 * Normaliza un objeto de producto crudo proveniente de la API REST de Salesforce LWR.
 */
function normalizarProductoProvefarma(rawProduct, precioLista = null) {
  const fields = rawProduct.fields || {};
  const imagen_url = resolverUrlImagenProvefarma(rawProduct.defaultImage?.url);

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
 * Ejecuta un GET JSON autenticado contra la API de Salesforce LWR con hasta 3 reintentos.
 */
async function peticionGetJsonProvefarma(context, url, refererUrl = URL_BASE_PROVEFARMA) {
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const response = await context.request.get(url, {
        headers: {
          Accept: 'application/json',
          Referer: refererUrl,
        },
        timeout: 30000,
      });

      const status = response.status();
      if (status === 401 || status === 403) {
        return { status, sesionInvalida: true, json: null };
      }

      if (status >= 500 && intento < 3) {
        await new Promise((r) => setTimeout(r, 1200 * intento));
        continue;
      }

      let json = null;
      try {
        json = await response.json();
      } catch {
        json = null;
      }

      // Si el servidor redirigió al HTML del login en vez de devolver JSON
      if (status === 200 && json === null) {
        return { status, sesionInvalida: true, json: null };
      }

      return { status, sesionInvalida: false, json };
    } catch (err) {
      if (intento === 3) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 1500 * intento));
    }
  }

  return { status: 0, sesionInvalida: false, json: null };
}

/**
 * Verifica que la cookie `sid` siga asociada a una sesión B2B autenticada (no usuario invitado).
 */
async function verificarSesionActivaProvefarma(context) {
  const url = `${BASE_WEBSTORE_API}/session-context?${QUERY_COMUN_LWR}`;
  const { status, sesionInvalida, json } = await peticionGetJsonProvefarma(context, url);

  if (sesionInvalida || status !== 200 || !json) {
    return false;
  }

  if (json.guestUser === true || !json.userId) {
    return false;
  }

  return true;
}

/**
 * Fase 1 (vía API directa): Obtiene en una sola petición el total exacto de productos y páginas
 * de la categoría desde /search/products?page=0 sin abrir ninguna pestaña del navegador.
 */
async function contarPaginasProvefarma(context, categoryUrl, onProgreso = null, maxLimite = 300) {
  const sesionOk = await verificarSesionActivaProvefarma(context);
  if (!sesionOk) {
    return { totalPaginas: 0, productosDetectados: 0, sesionInvalida: true };
  }

  const categoryId = extraerCategoryIdProvefarma(categoryUrl);
  const urlBusqueda =
    `${BASE_WEBSTORE_API}/search/products` +
    `?categoryId=${encodeURIComponent(categoryId)}` +
    `&page=0&includeQuantityRule=false&skipDecoration=true&${QUERY_COMUN_LWR}`;

  const { status, sesionInvalida, json } = await peticionGetJsonProvefarma(
    context,
    urlBusqueda,
    String(categoryUrl || URL_BASE_PROVEFARMA)
  );

  if (sesionInvalida || status === 401 || status === 403) {
    return { totalPaginas: 0, productosDetectados: 0, sesionInvalida: true };
  }

  const productsPage = json?.productsPage;
  if (status !== 200 || !productsPage || !Array.isArray(productsPage.products)) {
    return { totalPaginas: 0, productosDetectados: 0, sesionInvalida: true };
  }

  const totalProductos = Number(productsPage.total || productsPage.products.length || 0);
  const pageSize = Math.max(1, Number(productsPage.pageSize || 36));
  const paginasCalculadas = totalProductos > 0 ? Math.ceil(totalProductos / pageSize) : 0;
  const totalPaginas = Math.min(maxLimite, paginasCalculadas);

  if (typeof onProgreso === 'function' && totalPaginas > 0) {
    onProgreso({
      paginaActual: totalPaginas,
      productosDetectados: totalProductos,
    });
  }

  return {
    totalPaginas,
    productosDetectados: totalProductos,
    pageSize,
    sesionInvalida: false,
  };
}

/**
 * Consulta una página específica (1-indexed) directamente contra las 3 APIs REST de Provefarma:
 * 1) /search/products (IDs de la página)
 * 2) /products?ids=... (en lotes de hasta 20 IDs)
 * 3) /pricing/products?productIds=... (precios por cliente)
 */
async function consultarPaginaApiProvefarma(context, categoryId, pagina1Indexed, refererUrl) {
  const pageZeroIndexed = Math.max(0, Number(pagina1Indexed) - 1);
  const urlBusqueda =
    `${BASE_WEBSTORE_API}/search/products` +
    `?categoryId=${encodeURIComponent(categoryId)}` +
    `&page=${pageZeroIndexed}&includeQuantityRule=false&skipDecoration=true&${QUERY_COMUN_LWR}`;

  const busq = await peticionGetJsonProvefarma(context, urlBusqueda, refererUrl);
  if (busq.sesionInvalida || busq.status !== 200 || !busq.json?.productsPage) {
    return { productos: [], preciosMap: new Map(), sesionInvalida: busq.sesionInvalida };
  }

  const ids = (busq.json.productsPage.products || [])
    .map((item) => item && item.id)
    .filter(Boolean);

  if (ids.length === 0) {
    return { productos: [], preciosMap: new Map(), sesionInvalida: false };
  }

  // Dividir en lotes de máximo 20 IDs para el endpoint /products?ids=
  const lotesIds = [];
  for (let i = 0; i < ids.length; i += MAX_IDS_POR_PETICION) {
    lotesIds.push(ids.slice(i, i + MAX_IDS_POR_PETICION));
  }

  const promesasDetalle = lotesIds.map((lote) => {
    const urlDetalle =
      `${BASE_WEBSTORE_API}/products` +
      `?ids=${encodeURIComponent(lote.join(','))}` +
      `&includeAttributeSetInfo=true&includeQuantityRule=true` +
      `&includeProductSellingModels=true&includeGroupByAttributeVariationInfo=true` +
      `&${QUERY_COMUN_LWR}`;
    return peticionGetJsonProvefarma(context, urlDetalle, refererUrl);
  });

  const urlPrecios =
    `${BASE_WEBSTORE_API}/pricing/products` +
    `?productIds=${encodeURIComponent(ids.join(','))}&${QUERY_COMUN_LWR}`;
  const promesaPrecios = peticionGetJsonProvefarma(context, urlPrecios, refererUrl);

  const [respPrecios, ...respsDetalle] = await Promise.all([
    promesaPrecios,
    ...promesasDetalle,
  ]);

  const productosCrudos = [];
  for (const rDet of respsDetalle) {
    if (Array.isArray(rDet.json?.products)) {
      productosCrudos.push(...rDet.json.products);
    }
  }

  const preciosMap = new Map();
  const itemsPrecios = Array.isArray(respPrecios.json?.pricingLineItemResults)
    ? respPrecios.json.pricingLineItemResults
    : Array.isArray(respPrecios.json)
      ? respPrecios.json
      : [];

  for (const item of itemsPrecios) {
    if (item && item.productId) {
      const rawPrecio = item.unitPrice ?? item.listPrice ?? null;
      const precioNum = rawPrecio !== null && rawPrecio !== '' ? parseFloat(rawPrecio) : null;
      preciosMap.set(item.productId, Number.isNaN(precioNum) ? null : precioNum);
    }
  }

  return {
    productos: productosCrudos,
    preciosMap,
    sesionInvalida: false,
  };
}

/**
 * Fase 2 (vía API directa): Extrae y normaliza un rango de páginas (ej. bloque de 10 páginas)
 * directamente contra los endpoints REST de Salesforce sin renderizar HTML.
 */
async function extraerBloqueProvefarma(
  context,
  categoryUrl,
  paginaInicio,
  paginaFin,
  onPagina = null
) {
  const categoryId = extraerCategoryIdProvefarma(categoryUrl);
  const refererUrl = String(categoryUrl || URL_BASE_PROVEFARMA);
  const productosMap = new Map();
  const preciosGlobalMap = new Map();

  const CONCURRENCIA = 3;
  for (let pagBase = paginaInicio; pagBase <= paginaFin; pagBase += CONCURRENCIA) {
    const limiteGrupo = Math.min(pagBase + CONCURRENCIA - 1, paginaFin);
    const paginasGrupo = [];
    for (let p = pagBase; p <= limiteGrupo; p++) {
      paginasGrupo.push(p);
    }

    const resultadosGrupo = await Promise.all(
      paginasGrupo.map((numPag) =>
        consultarPaginaApiProvefarma(context, categoryId, numPag, refererUrl)
      )
    );

    for (let idx = 0; idx < resultadosGrupo.length; idx++) {
      const numPag = paginasGrupo[idx];
      const { productos, preciosMap } = resultadosGrupo[idx];

      for (const prod of productos) {
        if (prod && prod.id) {
          productosMap.set(prod.id, prod);
        }
      }
      for (const [idProd, precio] of preciosMap.entries()) {
        preciosGlobalMap.set(idProd, precio);
      }

      if (typeof onPagina === 'function') {
        onPagina({
          paginaActual: numPag,
          capturadosEnBloque: productosMap.size,
        });
      }
    }
  }

  return Array.from(productosMap.values()).map((prod) =>
    normalizarProductoProvefarma(prod, preciosGlobalMap.get(prod.id) ?? null)
  );
}

/**
 * Función directa para extraer hasta maxPaginas vía API REST.
 */
async function extraerCatalogoProvefarma(categoryUrl, maxPaginas = 50) {
  const { browser, context } = await obtenerContextoProvefarma();
  try {
    const conteo = await contarPaginasProvefarma(context, categoryUrl, null, maxPaginas);
    const limite = conteo.totalPaginas > 0 ? Math.min(maxPaginas, conteo.totalPaginas) : maxPaginas;
    return await extraerBloqueProvefarma(context, categoryUrl, 1, limite);
  } finally {
    await browser.close();
  }
}

module.exports = {
  PROVEEDOR_PROVEFARMA,
  SESSION_PATH,
  extraerCategoryIdProvefarma,
  iniciarSesionProvefarma,
  obtenerContextoProvefarma,
  verificarSesionActivaProvefarma,
  normalizarProductoProvefarma,
  contarPaginasProvefarma,
  extraerBloqueProvefarma,
  extraerCatalogoProvefarma,
};