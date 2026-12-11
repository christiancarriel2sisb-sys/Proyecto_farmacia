const { llacolen } = require('../config/env');
const {
  obtenerRutaSesion,
  crearNavegadorBase,
  guardarSesionContexto,
  obtenerContextoAutenticado,
} = require('../services/session.service');

const PROVEEDOR_LLACOLEN = 'llacolen';
const NOMBRE_DROGUERIA_BD = 'Llacolen';
const URL_BASE_LLACOLEN = 'https://llacolenvet.cl';
const URL_GRILLA_API = `${URL_BASE_LLACOLEN}/api/ecommerce/productos/grilla`;
const MAX_PRODUCTOS_POR_PAGINA = 50;
const SESSION_PATH = obtenerRutaSesion(PROVEEDOR_LLACOLEN);

/**
 * Inicia sesión en el portal B2B de Llacolen Vet usando el navegador base global
 * (headless, user-agent y camuflaje anti-bots) y guarda cookies + localStorage
 * en data/sessions/llacolen.json.
 */
async function iniciarSesionLlacolen({ headless = true } = {}) {
  if (!llacolen.url || !llacolen.user || !llacolen.pass) {
    throw new Error('Faltan LLACOLEN_URL, LLACOLEN_USER o LLACOLEN_PASS en el archivo .env');
  }

  const baseUrl = llacolen.url.replace(/\/+$/, '');
  const loginUrl = baseUrl.toLowerCase().endsWith('/login') ? baseUrl : `${baseUrl}/login`;

  const { browser, context } = await crearNavegadorBase({ headless });
  const page = await context.newPage();

  await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });

  const inputUsuario = page
    .locator(
      'input[type="email"][placeholder*="correo" i], input[type="email"], input[type="text"][placeholder*="correo" i], input[type="text"][placeholder*="usuario" i]'
    )
    .first();
  const inputPassword = page
    .locator('input[type="password"][placeholder*="contraseña" i], input[type="password"]')
    .first();
  const botonIngreso = page
    .locator(
      'button[type="submit"]:has-text("Iniciar Sesión"), button:has-text("Iniciar Sesión"), button:has-text("Ingresar")'
    )
    .first();

  await Promise.all([
    inputUsuario.waitFor({ state: 'visible', timeout: 30000 }),
    inputPassword.waitFor({ state: 'visible', timeout: 30000 }),
    botonIngreso.waitFor({ state: 'visible', timeout: 30000 }),
  ]);

  await inputUsuario.fill(llacolen.user);
  await inputPassword.fill(llacolen.pass);
  await botonIngreso.click();

  await inputPassword.waitFor({ state: 'hidden', timeout: 45000 });

  await page.waitForTimeout(2500);
  await guardarSesionContexto(context, PROVEEDOR_LLACOLEN);

  return { browser, context, page };
}

/**
 * Obtiene un contexto autenticado para Llacolen Vet reutilizando session.service.js
 * y persistiendo la sesión en data/sessions/llacolen.json.
 */
async function obtenerContextoLlacolen({ headless = true } = {}) {
  return obtenerContextoAutenticado({
    proveedor: PROVEEDOR_LLACOLEN,
    fnIniciarSesion: iniciarSesionLlacolen,
    cookieRequerida: 'auth_token',
    localStorageKey: 'auth_token',
    headless,
  });
}

/**
 * Extrae el token JWT `auth_token` desde el storageState actual del contexto.
 */
async function obtenerTokenSesionLlacolen(context) {
  const state = await context.storageState();
  const originEntry = (state.origins || []).find((o) =>
    o.origin.includes('llacolenvet.cl')
  );
  const lsToken = originEntry?.localStorage?.find((item) => item.name === 'auth_token')?.value;
  if (lsToken) {
    return lsToken;
  }

  const cookieToken = (state.cookies || []).find((c) => c.name === 'auth_token')?.value;
  return cookieToken || null;
}

/**
 * Resuelve la URL absoluta de imagen del producto en Llacolen Vet.
 */
function resolverUrlImagenLlacolen(rawImg) {
  if (!rawImg || typeof rawImg !== 'string') {
    return null;
  }

  const limpia = rawImg.trim();
  if (!limpia) {
    return null;
  }

  if (limpia.startsWith('http://') || limpia.startsWith('https://')) {
    return limpia;
  }

  return `${URL_BASE_LLACOLEN}${limpia.startsWith('/') ? '' : '/'}${limpia}`;
}

/**
 * Normaliza un objeto de producto crudo proveniente de /api/ecommerce/productos/grilla.
 */
function normalizarProductoLlacolen(rawProduct) {
  const nombre = rawProduct.nombre ? String(rawProduct.nombre).trim() : null;

  const rawBarcode = rawProduct.codbarra ? String(rawProduct.codbarra).trim() : '';
  const barcodeInvalido =
    !rawBarcode ||
    rawBarcode === '0' ||
    rawBarcode === '-' ||
    rawBarcode.toLowerCase() === 'null' ||
    rawBarcode.toLowerCase() === 's/c';

  const codigos_barra = barcodeInvalido
    ? []
    : rawBarcode.split(/[\s,;]+/).filter(Boolean);

  const rawPrecio =
    rawProduct.precio_final ?? rawProduct.precio_cliente ?? rawProduct.precio ?? null;
  const precioNum =
    rawPrecio !== null && rawPrecio !== undefined && rawPrecio !== ''
      ? parseFloat(rawPrecio)
      : null;
  const precio = Number.isNaN(precioNum) ? null : precioNum;

  let fecha_vencimiento = null;
  if (rawProduct.vence_lote) {
    const candidato = String(rawProduct.vence_lote).trim().slice(0, 10);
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
    imagen_url: resolverUrlImagenLlacolen(rawProduct.imagen),
  };
}

/**
 * Consulta una página específica del catálogo vía POST /api/ecommerce/productos/grilla.
 */
async function consultarPaginaGrillaLlacolen(
  context,
  token,
  pagina,
  productosPorPagina = MAX_PRODUCTOS_POR_PAGINA
) {
  const response = await context.request.post(URL_GRILLA_API, {
    headers: {
      Referer: `${URL_BASE_LLACOLEN}/productos`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    data: {
      tipo: 'Grupo',
      codigo: '',
      texto: '',
      grupo_codigo: '',
      subgrupo_codigo: '',
      stock_filtro: 'todos',
      orden: 1,
      productos_por_pagina: productosPorPagina,
      pagina,
      mostrar_sin_stock: false,
    },
    timeout: 30000,
  });

  const status = response.status();
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }

  return { status, json };
}

/**
 * Extrae todo el catálogo de Llacolen Vet paginando la API (50 productos por página).
 */
async function extraerCatalogoLlacolen(context, onProgreso = null) {
  const token = await obtenerTokenSesionLlacolen(context);
  if (!token) {
    return { sesionInvalida: true, totalPaginas: 0, totalProductos: 0, productos: [] };
  }

  const primera = await consultarPaginaGrillaLlacolen(context, token, 1);
  if (
    primera.status === 401 ||
    primera.status === 403 ||
    !primera.json?.success ||
    !Array.isArray(primera.json?.data?.productos)
  ) {
    return { sesionInvalida: true, totalPaginas: 0, totalProductos: 0, productos: [] };
  }

  const paginacion = primera.json.data.paginacion || {};
  const totalPaginas = Math.max(1, Number(paginacion.total_paginas || 1));
  const totalEsperado = Number(paginacion.total_productos || primera.json.data.productos.length);
  const rawProductos = [...primera.json.data.productos];

  if (typeof onProgreso === 'function') {
    onProgreso({ paginaActual: 1, totalPaginas, extraidos: rawProductos.length, totalEsperado });
  }

  const CONCURRENCIA = 4;
  for (let inicio = 2; inicio <= totalPaginas; inicio += CONCURRENCIA) {
    const fin = Math.min(inicio + CONCURRENCIA - 1, totalPaginas);
    const promesas = [];
    for (let pag = inicio; pag <= fin; pag++) {
      promesas.push(consultarPaginaGrillaLlacolen(context, token, pag));
    }

    const resultados = await Promise.all(promesas);
    for (let i = 0; i < resultados.length; i++) {
      const { status, json } = resultados[i];
      if (status === 401 || status === 403) {
        return { sesionInvalida: true, totalPaginas: 0, totalProductos: 0, productos: [] };
      }
      if (json?.success && Array.isArray(json?.data?.productos)) {
        rawProductos.push(...json.data.productos);
      }
    }

    if (typeof onProgreso === 'function') {
      onProgreso({
        paginaActual: fin,
        totalPaginas,
        extraidos: rawProductos.length,
        totalEsperado,
      });
    }
  }

  const productos = rawProductos
    .map(normalizarProductoLlacolen)
    .filter((item) => Boolean(item.nombre));

  return {
    sesionInvalida: false,
    totalPaginas,
    totalProductos: productos.length,
    productos,
  };
}

module.exports = {
  PROVEEDOR_LLACOLEN,
  NOMBRE_DROGUERIA_BD,
  SESSION_PATH,
  iniciarSesionLlacolen,
  obtenerContextoLlacolen,
  normalizarProductoLlacolen,
  extraerCatalogoLlacolen,
};
