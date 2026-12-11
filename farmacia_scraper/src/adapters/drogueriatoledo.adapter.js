const { drogueriatoledo } = require('../config/env');
const {
  obtenerRutaSesion,
  crearNavegadorBase,
  guardarSesionContexto,
  obtenerContextoAutenticado,
} = require('../services/session.service');

const PROVEEDOR_DROGUERIATOLEDO = 'drogueriatoledo';
const NOMBRE_DROGUERIA_BD = 'Drogueria Toledo';
const URL_BASE_DROGUERIATOLEDO = 'https://drogueriatoledo.cl';
const URL_GRILLA_API = `${URL_BASE_DROGUERIATOLEDO}/api/ecommerce/productos/grilla`;
const MAX_PRODUCTOS_POR_PAGINA = 50;
const SESSION_PATH = obtenerRutaSesion(PROVEEDOR_DROGUERIATOLEDO);

/**
 * Inicia sesión en el portal B2B de Droguería Toledo usando el navegador base global
 * (headless, user-agent y camuflaje anti-bots) y guarda cookies + localStorage
 * en data/sessions/drogueriatoledo.json.
 */
async function iniciarSesionDrogueriaToledo({ headless = true } = {}) {
  if (!drogueriatoledo.url || !drogueriatoledo.user || !drogueriatoledo.pass) {
    throw new Error(
      'Faltan DROGUERIATOLEDO_URL, DROGUERIATOLEDO_USER o DROGUERIATOLEDO_PASS en el archivo .env'
    );
  }

  const { browser, context } = await crearNavegadorBase({ headless });
  const page = await context.newPage();

  await page.goto(drogueriatoledo.url, { waitUntil: 'domcontentloaded', timeout: 35000 });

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
      'button[type="submit"]:has-text("Iniciar Sesión"), button:has-text("Iniciar Sesión"), button[type="submit"], button:has-text("Ingresar")'
    )
    .first();

  await Promise.all([
    inputUsuario.waitFor({ state: 'visible', timeout: 30000 }),
    inputPassword.waitFor({ state: 'visible', timeout: 30000 }),
    botonIngreso.waitFor({ state: 'visible', timeout: 30000 }),
  ]);

  await inputUsuario.fill(drogueriatoledo.user);
  await inputPassword.fill(drogueriatoledo.pass);
  await botonIngreso.click();

  await inputPassword.waitFor({ state: 'hidden', timeout: 45000 });

  await page.waitForTimeout(2500);
  await guardarSesionContexto(context, PROVEEDOR_DROGUERIATOLEDO);

  return { browser, context, page };
}

/**
 * Obtiene un contexto autenticado para Droguería Toledo reutilizando session.service.js
 * y persistiendo la sesión en data/sessions/drogueriatoledo.json.
 */
async function obtenerContextoDrogueriaToledo({ headless = true } = {}) {
  return obtenerContextoAutenticado({
    proveedor: PROVEEDOR_DROGUERIATOLEDO,
    fnIniciarSesion: iniciarSesionDrogueriaToledo,
    cookieRequerida: 'auth_token',
    localStorageKey: 'auth_token',
    headless,
  });
}

/**
 * Extrae el token JWT `auth_token` desde el storageState actual del contexto.
 */
async function obtenerTokenSesionDrogueriaToledo(context) {
  const state = await context.storageState();
  const originEntry = (state.origins || []).find((o) =>
    o.origin.includes('drogueriatoledo.cl')
  );
  const lsToken = originEntry?.localStorage?.find((item) => item.name === 'auth_token')?.value;
  if (lsToken) {
    return lsToken;
  }

  const cookieToken = (state.cookies || []).find((c) => c.name === 'auth_token')?.value;
  return cookieToken || null;
}

/**
 * Resuelve la URL absoluta de imagen del producto en Droguería Toledo.
 */
function resolverUrlImagenDrogueriaToledo(rawImg) {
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

  return `${URL_BASE_DROGUERIATOLEDO}${limpia.startsWith('/') ? '' : '/'}${limpia}`;
}

/**
 * Normaliza un objeto de producto crudo proveniente de /api/ecommerce/productos/grilla.
 */
function normalizarProductoDrogueriaToledo(rawProduct) {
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
    imagen_url: resolverUrlImagenDrogueriaToledo(rawProduct.imagen),
  };
}

/**
 * Consulta una página específica del catálogo vía POST /api/ecommerce/productos/grilla.
 */
async function consultarPaginaGrillaDrogueriaToledo(
  context,
  token,
  pagina,
  productosPorPagina = MAX_PRODUCTOS_POR_PAGINA
) {
  const response = await context.request.post(URL_GRILLA_API, {
    headers: {
      Referer: `${URL_BASE_DROGUERIATOLEDO}/productos`,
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
 * Extrae todo el catálogo de Droguería Toledo paginando la API (50 productos por página).
 */
async function extraerCatalogoDrogueriaToledo(context, onProgreso = null) {
  const token = await obtenerTokenSesionDrogueriaToledo(context);
  if (!token) {
    return { sesionInvalida: true, totalPaginas: 0, totalProductos: 0, productos: [] };
  }

  const primera = await consultarPaginaGrillaDrogueriaToledo(context, token, 1);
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
      promesas.push(consultarPaginaGrillaDrogueriaToledo(context, token, pag));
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
    .map(normalizarProductoDrogueriaToledo)
    .filter((item) => Boolean(item.nombre));

  return {
    sesionInvalida: false,
    totalPaginas,
    totalProductos: productos.length,
    productos,
  };
}

module.exports = {
  PROVEEDOR_DROGUERIATOLEDO,
  NOMBRE_DROGUERIA_BD,
  SESSION_PATH,
  iniciarSesionDrogueriaToledo,
  obtenerContextoDrogueriaToledo,
  normalizarProductoDrogueriaToledo,
  extraerCatalogoDrogueriaToledo,
};
