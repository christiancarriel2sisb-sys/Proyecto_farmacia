const {
  PROVEEDOR_PROVEFARMA,
  iniciarSesionProvefarma,
  contarPaginasProvefarma,
  extraerBloqueProvefarma,
} = require('../adapters/provefarma.adapter');
const { extraerCatalogoMediven } = require('../adapters/mediven.adapter');
const {
  PROVEEDOR_DROGUERIATOLEDO,
  NOMBRE_DROGUERIA_BD,
  iniciarSesionDrogueriaToledo,
  obtenerContextoDrogueriaToledo,
  extraerCatalogoDrogueriaToledo,
} = require('../adapters/drogueriatoledo.adapter');
const {
  PROVEEDOR_LLACOLEN,
  NOMBRE_DROGUERIA_BD: NOMBRE_DROGUERIA_LLACOLEN_BD,
  iniciarSesionLlacolen,
  obtenerContextoLlacolen,
  extraerCatalogoLlacolen,
} = require('../adapters/llacolen.adapter');
const {
  obtenerContextoAutenticado,
  eliminarSesionGuardada,
} = require('../services/session.service');
const { descargarImagenProducto } = require('../services/imagen.service');
const { guardarProductos, contarProductos } = require('../models/producto.model');

const TAMANO_BLOQUE = 10;
const TAMANO_BLOQUE_MEDIVEN = 100;
const TAMANO_BLOQUE_TOLEDO = 100;
const TAMANO_BLOQUE_LLACOLEN = 100;
let ultimaLineaConsola = '';

function formatearDuracion(segundos) {
  if (segundos === null || segundos === undefined || !Number.isFinite(segundos)) {
    return 'calc...';
  }
  const s = Math.max(0, Math.round(segundos));
  const min = Math.floor(s / 60);
  const seg = s % 60;
  return min > 0 ? `${min}m${String(seg).padStart(2, '0')}s` : `${seg}s`;
}

/**
 * Sobrescribe siempre la misma línea en consola sin provocar saltos de línea
 * cuando el panel de la terminal es angosto (evita que el word-wrap deje líneas repetidas).
 */
function dibujarLineaConsola(texto, saltoFinal = false) {
  if (!process.stdout.isTTY) {
    if (saltoFinal) {
      console.log(texto);
    }
    return;
  }

  const anchoMax = Math.max(20, (process.stdout.columns || 80) - 1);
  const textoAjustado =
    !saltoFinal && texto.length > anchoMax ? texto.slice(0, anchoMax) : texto;

  if (!saltoFinal && textoAjustado === ultimaLineaConsola) {
    return;
  }

  ultimaLineaConsola = saltoFinal ? '' : textoAjustado;
  process.stdout.write(`\r\x1b[2K${textoAjustado}${saltoFinal ? '\n' : ''}`);
}

/**
 * Orquesta el scraping en 2 fases actualizando una única línea limpia en consola:
 * 1) Recorre todas las páginas para determinar el total exacto de páginas del catálogo.
 * 2) Extrae en bloques de 10 páginas, descarga sus imágenes reales e inserta cada bloque en MariaDB.
 */
async function ejecutarScrapingProvefarma(categoryUrl, maxPaginas = 300, onProgreso = null) {
  const notificar = (datos) => {
    if (typeof onProgreso === 'function') {
      onProgreso(datos);
    }
  };

  console.log('\n============================================================');
  console.log(' INICIANDO PROVEFARMA (AUTH PLAYWRIGHT + CONSULTA DIRECTA API)');
  console.log('============================================================');

  notificar({ cargando: true, fase: 'iniciando' });

  let { browser, context } = await obtenerContextoAutenticado({
    proveedor: PROVEEDOR_PROVEFARMA,
    fnIniciarSesion: iniciarSesionProvefarma,
    cookieRequerida: 'sid',
  });

  try {
    // =========================================================================
    // FASE 1: Consultar total exacto de páginas directamente vía API REST
    // =========================================================================
    console.log('\n[Fase 1/2] Consultando total de páginas del catálogo vía API...');
    const inicioConteoMs = Date.now();

    const callbackConteo = ({ paginaActual, productosDetectados }) => {
      const segTranscurridos = Math.round((Date.now() - inicioConteoMs) / 1000);

      dibujarLineaConsola(
        `Contando | Pág ${paginaActual} | ${productosDetectados} prods | ${formatearDuracion(segTranscurridos)}`
      );

      notificar({
        cargando: true,
        fase: 'contando',
        paginaActual,
        totalPaginas: paginaActual,
      });
    };

    let conteo = await contarPaginasProvefarma(context, categoryUrl, callbackConteo, maxPaginas);

    // Si la sesión guardada fue rechazada en la página 1, renovar login automáticamente
    if (conteo.sesionInvalida) {
      dibujarLineaConsola('[Aviso] Sesión expirada en Provefarma. Renovando login...', true);
      eliminarSesionGuardada(PROVEEDOR_PROVEFARMA);
      await browser.close().catch(() => {});

      const nuevo = await iniciarSesionProvefarma();
      await nuevo.page.close().catch(() => {});
      browser = nuevo.browser;
      context = nuevo.context;

      conteo = await contarPaginasProvefarma(context, categoryUrl, callbackConteo, maxPaginas);
    }

    const totalPaginas = conteo.totalPaginas;

    if (totalPaginas === 0) {
      dibujarLineaConsola('[Scraper] No se detectaron páginas con productos.', true);
      const totalActualBd = await contarProductos();
      notificar({
        cargando: false,
        fase: 'completado',
        porcentaje: 100,
        guardadosEnBd: totalActualBd,
      });
      return 0;
    }

    const totalBloques = Math.ceil(totalPaginas / TAMANO_BLOQUE);
    dibujarLineaConsola(
      `[Fase 1/2 OK] ${totalPaginas} páginas detectadas (${totalBloques} bloques de 10 págs).`,
      true
    );

    // =========================================================================
    // FASE 2: Extracción por bloques de 10 páginas + imágenes + guardado en BD
    // =========================================================================
    console.log('\n[Fase 2/2] Extrayendo y guardando por bloques de 10 páginas:\n');

    const inicioFase2Ms = Date.now();
    const unidadesTotales = totalPaginas * 2;
    let unidadesCompletadas = 0;
    let totalEnBd = await contarProductos();

    const actualizarEstadoConsola = (paginaActual, bloqueActual, detalleFinal = '') => {
      const porcentaje = Math.min(99, Math.round((unidadesCompletadas / unidadesTotales) * 100));
      const paginasRestantes = Math.max(0, totalPaginas - paginaActual);
      const transcurridoSeg = (Date.now() - inicioFase2Ms) / 1000;
      const etaSeg =
        unidadesCompletadas > 0
          ? (transcurridoSeg / unidadesCompletadas) * (unidadesTotales - unidadesCompletadas)
          : null;

      const sufijo = detalleFinal ? ` | ${detalleFinal}` : '';
      dibujarLineaConsola(
        `Bloque ${bloqueActual}/${totalBloques} | Pág ${paginaActual}/${totalPaginas} (faltan ${paginasRestantes}) | Falta: ${formatearDuracion(etaSeg)} | BD: ${totalEnBd}${sufijo}`
      );

      notificar({
        cargando: true,
        fase: 'extrayendo',
        paginaActual,
        totalPaginas,
        paginasRestantes,
        bloqueActual,
        totalBloques,
        porcentaje,
        tiempoRestanteSeg: etaSeg !== null ? Math.round(etaSeg) : null,
        guardadosEnBd: totalEnBd,
      });
    };

    for (let bloqueActual = 1; bloqueActual <= totalBloques; bloqueActual++) {
      const paginaInicio = (bloqueActual - 1) * TAMANO_BLOQUE + 1;
      const paginaFin = Math.min(paginaInicio + TAMANO_BLOQUE - 1, totalPaginas);
      const cantidadPaginasBloque = paginaFin - paginaInicio + 1;

      actualizarEstadoConsola(paginaInicio - 1, bloqueActual, `Págs ${paginaInicio}-${paginaFin}`);

      const productosBloque = await extraerBloqueProvefarma(
        context,
        categoryUrl,
        paginaInicio,
        paginaFin,
        ({ paginaActual }) => {
          unidadesCompletadas += 1;
          actualizarEstadoConsola(paginaActual, bloqueActual);
        }
      );

      // Descargar imágenes reales del bloque
      const loteConImagen = [];
      const totalImgsBloque = productosBloque.length;

      for (let i = 0; i < totalImgsBloque; i++) {
        const prod = productosBloque[i];
        const nombreArchivo =
          Array.isArray(prod.codigos_barra) && prod.codigos_barra.length > 0
            ? prod.codigos_barra[0]
            : prod.nombre;

        const imagen_local = await descargarImagenProducto(
          context,
          prod.imagen_url,
          nombreArchivo
        );

        loteConImagen.push({
          nombre: prod.nombre,
          codigos_barra: prod.codigos_barra,
          precio: prod.precio,
          fecha_vencimiento: prod.fecha_vencimiento,
          imagen_local,
        });

        const progresoImgUnidades =
          ((i + 1) / Math.max(1, totalImgsBloque)) * cantidadPaginasBloque;
        const baseUnidades = (paginaInicio - 1) * 2 + cantidadPaginasBloque;
        unidadesCompletadas = baseUnidades + progresoImgUnidades;

        actualizarEstadoConsola(paginaFin, bloqueActual, `Fotos ${i + 1}/${totalImgsBloque}`);
      }

      // Guardar el bloque de 10 páginas en MariaDB
      unidadesCompletadas = paginaFin * 2;
      actualizarEstadoConsola(paginaFin, bloqueActual, 'Guardando BD...');

      totalEnBd = await guardarProductos(loteConImagen, 'Provefarma');

      dibujarLineaConsola(
        `✔ Bloque ${bloqueActual}/${totalBloques} guardado (págs ${paginaInicio}-${paginaFin}, +${loteConImagen.length} prods) | BD: ${totalEnBd}`,
        true
      );
    }

    const totalFinalBd = await contarProductos();
    const tiempoTotalSeg = (Date.now() - inicioFase2Ms) / 1000;

    dibujarLineaConsola(
      `Completado en ${formatearDuracion(tiempoTotalSeg)} | Pág ${totalPaginas}/${totalPaginas} (faltan 0) | Falta: 0s | BD: ${totalFinalBd}`,
      true
    );
    console.log('============================================================\n');

    notificar({
      cargando: false,
      fase: 'completado',
      paginaActual: totalPaginas,
      totalPaginas,
      paginasRestantes: 0,
      bloqueActual: totalBloques,
      totalBloques,
      porcentaje: 100,
      tiempoRestanteSeg: 0,
      guardadosEnBd: totalFinalBd,
    });

    return totalFinalBd;
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Orquesta el scraping de Mediven:
 * 1) Descarga el JSON único con todos los productos desde Mediven (headless: true).
 * 2) Registra "Mediven" en la tabla droguerias y guarda los productos en MariaDB
 *    en bloques de 100 productos mostrando progreso en vivo en una sola línea de consola.
 */
async function ejecutarScrapingMediven(onProgreso = null) {
  const notificar = (datos) => {
    if (typeof onProgreso === 'function') {
      onProgreso(datos);
    }
  };

  console.log('\n============================================================');
  console.log(' INICIANDO SCRAPER MEDIVEN (BLOQUES DE 100 PRODUCTOS)');
  console.log('============================================================');

  console.log('\n[Fase 1/2] Obteniendo catálogo JSON completo desde Mediven...');
  const inicioTotalMs = Date.now();
  notificar({ cargando: true, fase: 'extrayendo_json' });

  const productos = await extraerCatalogoMediven({ headless: true });
  const totalProductos = productos.length;
  const segDescarga = (Date.now() - inicioTotalMs) / 1000;

  if (totalProductos === 0) {
    dibujarLineaConsola('[Mediven] No se encontraron productos en el catálogo.', true);
    return 0;
  }

  const totalBloques = Math.ceil(totalProductos / TAMANO_BLOQUE_MEDIVEN);
  dibujarLineaConsola(
    `[Fase 1/2 OK] ${totalProductos} productos obtenidos en ${formatearDuracion(segDescarga)} (${totalBloques} bloques de ${TAMANO_BLOQUE_MEDIVEN} prods).`,
    true
  );

  console.log('\n[Fase 2/2] Guardando en MariaDB (droguería: Mediven) por bloques de 100:\n');

  const inicioGuardadoMs = Date.now();
  let totalEnBd = await contarProductos();

  for (let bloqueActual = 1; bloqueActual <= totalBloques; bloqueActual++) {
    const idxInicio = (bloqueActual - 1) * TAMANO_BLOQUE_MEDIVEN;
    const idxFin = Math.min(idxInicio + TAMANO_BLOQUE_MEDIVEN, totalProductos);
    const lote = productos.slice(idxInicio, idxFin);

    totalEnBd = await guardarProductos(lote, 'Mediven');

    const bloquesRestantes = totalBloques - bloqueActual;
    const prodsRestantes = totalProductos - idxFin;
    const transcurridoSeg = (Date.now() - inicioGuardadoMs) / 1000;
    const etaSeg =
      bloqueActual > 0 ? (transcurridoSeg / bloqueActual) * bloquesRestantes : null;

    dibujarLineaConsola(
      `Bloque ${bloqueActual}/${totalBloques} (faltan ${bloquesRestantes}) | Prods ${idxFin}/${totalProductos} (faltan ${prodsRestantes}) | Falta: ${formatearDuracion(etaSeg)} | BD: ${totalEnBd}`
    );

    notificar({
      cargando: true,
      fase: 'guardando',
      bloqueActual,
      totalBloques,
      procesados: idxFin,
      totalProductos,
      tiempoRestanteSeg: etaSeg !== null ? Math.round(etaSeg) : null,
      guardadosEnBd: totalEnBd,
    });
  }

  const tiempoTotalSeg = (Date.now() - inicioTotalMs) / 1000;
  const totalFinalBd = await contarProductos();

  dibujarLineaConsola(
    `Completado en ${formatearDuracion(tiempoTotalSeg)} | Bloques ${totalBloques}/${totalBloques} (faltan 0) | Prods ${totalProductos}/${totalProductos} | Falta: 0s | BD: ${totalFinalBd}`,
    true
  );
  console.log('============================================================\n');

  notificar({
    cargando: false,
    fase: 'completado',
    bloqueActual: totalBloques,
    totalBloques,
    procesados: totalProductos,
    totalProductos,
    porcentaje: 100,
    tiempoRestanteSeg: 0,
    guardadosEnBd: totalFinalBd,
  });

  return totalFinalBd;
}

/**
 * Orquesta el scraping vía API de Droguería Toledo:
 * 1) Obtiene contexto autenticado y consulta POST /api/ecommerce/productos/grilla (50 prods/pág).
 * 2) Descarga imágenes en lotes y guarda en MariaDB bajo la droguería "Drogueria Toledo".
 */
async function ejecutarScrapingDrogueriaToledo(onProgreso = null) {
  const notificar = (datos) => {
    if (typeof onProgreso === 'function') {
      onProgreso(datos);
    }
  };

  console.log('\n============================================================');
  console.log(' INICIANDO SCRAPER DROGUERIA TOLEDO (API + BLOQUES DE 100)');
  console.log('============================================================');

  const inicioTotalMs = Date.now();
  notificar({ cargando: true, fase: 'extrayendo_api' });
  console.log('\n[Fase 1/2] Extrayendo catálogo completo vía API...');

  let { browser, context } = await obtenerContextoDrogueriaToledo({ headless: true });

  try {
    const callbackApi = ({ paginaActual, totalPaginas, extraidos }) => {
      dibujarLineaConsola(
        `API | Pág ${paginaActual}/${totalPaginas} | ${extraidos} prods extraídos`
      );
      notificar({
        cargando: true,
        fase: 'extrayendo_api',
        paginaActual,
        totalPaginas,
        extraidos,
      });
    };

    let resultado = await extraerCatalogoDrogueriaToledo(context, callbackApi);

    if (resultado.sesionInvalida) {
      dibujarLineaConsola(
        '[Drogueria Toledo] Sesión expirada. Renovando login automáticamente...',
        true
      );
      eliminarSesionGuardada(PROVEEDOR_DROGUERIATOLEDO);
      await browser.close().catch(() => {});

      const nuevo = await iniciarSesionDrogueriaToledo({ headless: true });
      await nuevo.page.close().catch(() => {});
      browser = nuevo.browser;
      context = nuevo.context;

      resultado = await extraerCatalogoDrogueriaToledo(context, callbackApi);
    }

    const productos = resultado.productos || [];
    const totalProductos = productos.length;

    if (totalProductos === 0) {
      dibujarLineaConsola('[Drogueria Toledo] No se encontraron productos en la API.', true);
      return 0;
    }

    const totalBloques = Math.ceil(totalProductos / TAMANO_BLOQUE_TOLEDO);
    const segApi = (Date.now() - inicioTotalMs) / 1000;
    dibujarLineaConsola(
      `[Fase 1/2 OK] ${totalProductos} productos obtenidos en ${formatearDuracion(segApi)} (${totalBloques} bloques de ${TAMANO_BLOQUE_TOLEDO}).`,
      true
    );

    console.log(
      `\n[Fase 2/2] Descargando imágenes y guardando en MariaDB (droguería: ${NOMBRE_DROGUERIA_BD}):\n`
    );

    const inicioGuardadoMs = Date.now();
    let totalEnBd = await contarProductos();
    const CONCURRENCIA_IMG = 8;

    for (let bloqueActual = 1; bloqueActual <= totalBloques; bloqueActual++) {
      const idxInicio = (bloqueActual - 1) * TAMANO_BLOQUE_TOLEDO;
      const idxFin = Math.min(idxInicio + TAMANO_BLOQUE_TOLEDO, totalProductos);
      const lote = productos.slice(idxInicio, idxFin);

      const loteConImagen = [];
      for (let i = 0; i < lote.length; i += CONCURRENCIA_IMG) {
        const subLote = lote.slice(i, i + CONCURRENCIA_IMG);
        const procesadosSub = await Promise.all(
          subLote.map(async (prod) => {
            const nombreArchivo =
              Array.isArray(prod.codigos_barra) && prod.codigos_barra.length > 0
                ? prod.codigos_barra[0]
                : prod.nombre;
            const imagen_local = await descargarImagenProducto(
              context,
              prod.imagen_url,
              nombreArchivo
            );
            return {
              nombre: prod.nombre,
              codigos_barra: prod.codigos_barra,
              precio: prod.precio,
              fecha_vencimiento: prod.fecha_vencimiento,
              imagen_local,
            };
          })
        );
        loteConImagen.push(...procesadosSub);
      }

      totalEnBd = await guardarProductos(loteConImagen, NOMBRE_DROGUERIA_BD);

      const bloquesRestantes = totalBloques - bloqueActual;
      const prodsRestantes = totalProductos - idxFin;
      const transcurridoSeg = (Date.now() - inicioGuardadoMs) / 1000;
      const etaSeg =
        bloqueActual > 0 ? (transcurridoSeg / bloqueActual) * bloquesRestantes : null;

      dibujarLineaConsola(
        `Bloque ${bloqueActual}/${totalBloques} (faltan ${bloquesRestantes}) | Prods ${idxFin}/${totalProductos} (faltan ${prodsRestantes}) | Falta: ${formatearDuracion(etaSeg)} | BD: ${totalEnBd}`
      );

      notificar({
        cargando: true,
        fase: 'guardando',
        bloqueActual,
        totalBloques,
        procesados: idxFin,
        totalProductos,
        tiempoRestanteSeg: etaSeg !== null ? Math.round(etaSeg) : null,
        guardadosEnBd: totalEnBd,
      });
    }

    const tiempoTotalSeg = (Date.now() - inicioTotalMs) / 1000;
    const totalFinalBd = await contarProductos();

    dibujarLineaConsola(
      `Completado en ${formatearDuracion(tiempoTotalSeg)} | Bloques ${totalBloques}/${totalBloques} (faltan 0) | Prods ${totalProductos}/${totalProductos} | Falta: 0s | BD: ${totalFinalBd}`,
      true
    );
    console.log('============================================================\n');

    notificar({
      cargando: false,
      fase: 'completado',
      bloqueActual: totalBloques,
      totalBloques,
      procesados: totalProductos,
      totalProductos,
      porcentaje: 100,
      tiempoRestanteSeg: 0,
      guardadosEnBd: totalFinalBd,
    });

    return totalFinalBd;
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Orquesta el scraping vía API de Llacolen Vet:
 * 1) Obtiene contexto autenticado y consulta POST /api/ecommerce/productos/grilla (50 prods/pág).
 * 2) Descarga imágenes en lotes y guarda en MariaDB bajo la droguería "Llacolen".
 */
async function ejecutarScrapingLlacolen(onProgreso = null) {
  const notificar = (datos) => {
    if (typeof onProgreso === 'function') {
      onProgreso(datos);
    }
  };

  console.log('\n============================================================');
  console.log(' INICIANDO SCRAPER LLACOLEN (API + BLOQUES DE 100)');
  console.log('============================================================');

  const inicioTotalMs = Date.now();
  notificar({ cargando: true, fase: 'extrayendo_api' });
  console.log('\n[Fase 1/2] Extrayendo catálogo completo vía API...');

  let { browser, context } = await obtenerContextoLlacolen({ headless: true });

  try {
    const callbackApi = ({ paginaActual, totalPaginas, extraidos }) => {
      dibujarLineaConsola(
        `API | Pág ${paginaActual}/${totalPaginas} | ${extraidos} prods extraídos`
      );
      notificar({
        cargando: true,
        fase: 'extrayendo_api',
        paginaActual,
        totalPaginas,
        extraidos,
      });
    };

    let resultado = await extraerCatalogoLlacolen(context, callbackApi);

    if (resultado.sesionInvalida) {
      dibujarLineaConsola(
        '[Llacolen] Sesión expirada. Renovando login automáticamente...',
        true
      );
      eliminarSesionGuardada(PROVEEDOR_LLACOLEN);
      await browser.close().catch(() => {});

      const nuevo = await iniciarSesionLlacolen({ headless: true });
      await nuevo.page.close().catch(() => {});
      browser = nuevo.browser;
      context = nuevo.context;

      resultado = await extraerCatalogoLlacolen(context, callbackApi);
    }

    const productos = resultado.productos || [];
    const totalProductos = productos.length;

    if (totalProductos === 0) {
      dibujarLineaConsola('[Llacolen] No se encontraron productos en la API.', true);
      return 0;
    }

    const totalBloques = Math.ceil(totalProductos / TAMANO_BLOQUE_LLACOLEN);
    const segApi = (Date.now() - inicioTotalMs) / 1000;
    dibujarLineaConsola(
      `[Fase 1/2 OK] ${totalProductos} productos obtenidos en ${formatearDuracion(segApi)} (${totalBloques} bloques de ${TAMANO_BLOQUE_LLACOLEN}).`,
      true
    );

    console.log(
      `\n[Fase 2/2] Descargando imágenes y guardando en MariaDB (droguería: ${NOMBRE_DROGUERIA_LLACOLEN_BD}):\n`
    );

    const inicioGuardadoMs = Date.now();
    let totalEnBd = await contarProductos();
    const CONCURRENCIA_IMG = 8;

    for (let bloqueActual = 1; bloqueActual <= totalBloques; bloqueActual++) {
      const idxInicio = (bloqueActual - 1) * TAMANO_BLOQUE_LLACOLEN;
      const idxFin = Math.min(idxInicio + TAMANO_BLOQUE_LLACOLEN, totalProductos);
      const lote = productos.slice(idxInicio, idxFin);

      const loteConImagen = [];
      for (let i = 0; i < lote.length; i += CONCURRENCIA_IMG) {
        const subLote = lote.slice(i, i + CONCURRENCIA_IMG);
        const procesadosSub = await Promise.all(
          subLote.map(async (prod) => {
            const nombreArchivo =
              Array.isArray(prod.codigos_barra) && prod.codigos_barra.length > 0
                ? prod.codigos_barra[0]
                : prod.nombre;
            const imagen_local = await descargarImagenProducto(
              context,
              prod.imagen_url,
              nombreArchivo
            );
            return {
              nombre: prod.nombre,
              codigos_barra: prod.codigos_barra,
              precio: prod.precio,
              fecha_vencimiento: prod.fecha_vencimiento,
              imagen_local,
            };
          })
        );
        loteConImagen.push(...procesadosSub);
      }

      totalEnBd = await guardarProductos(loteConImagen, NOMBRE_DROGUERIA_LLACOLEN_BD);

      const bloquesRestantes = totalBloques - bloqueActual;
      const prodsRestantes = totalProductos - idxFin;
      const transcurridoSeg = (Date.now() - inicioGuardadoMs) / 1000;
      const etaSeg =
        bloqueActual > 0 ? (transcurridoSeg / bloqueActual) * bloquesRestantes : null;

      dibujarLineaConsola(
        `Bloque ${bloqueActual}/${totalBloques} (faltan ${bloquesRestantes}) | Prods ${idxFin}/${totalProductos} (faltan ${prodsRestantes}) | Falta: ${formatearDuracion(etaSeg)} | BD: ${totalEnBd}`
      );

      notificar({
        cargando: true,
        fase: 'guardando',
        bloqueActual,
        totalBloques,
        procesados: idxFin,
        totalProductos,
        tiempoRestanteSeg: etaSeg !== null ? Math.round(etaSeg) : null,
        guardadosEnBd: totalEnBd,
      });
    }

    const tiempoTotalSeg = (Date.now() - inicioTotalMs) / 1000;
    const totalFinalBd = await contarProductos();

    dibujarLineaConsola(
      `Completado en ${formatearDuracion(tiempoTotalSeg)} | Bloques ${totalBloques}/${totalBloques} (faltan 0) | Prods ${totalProductos}/${totalProductos} | Falta: 0s | BD: ${totalFinalBd}`,
      true
    );
    console.log('============================================================\n');

    notificar({
      cargando: false,
      fase: 'completado',
      bloqueActual: totalBloques,
      totalBloques,
      procesados: totalProductos,
      totalProductos,
      porcentaje: 100,
      tiempoRestanteSeg: 0,
      guardadosEnBd: totalFinalBd,
    });

    return totalFinalBd;
  } finally {
    await browser.close().catch(() => {});
  }
}

module.exports = {
  ejecutarScrapingProvefarma,
  ejecutarScrapingMediven,
  ejecutarScrapingDrogueriaToledo,
  ejecutarScrapingLlacolen,
};
