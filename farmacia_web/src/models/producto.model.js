const fs = require('fs');
const path = require('path');
const { pool } = require('../config/db');

const IMG_DIR = path.join(__dirname, '..', '..', 'public', 'img', 'medicamentos');
const PREFIJO_IMG_WEB = '/img/medicamentos/';

const DROGUERIAS_CANONICAS = [
  { clave: 'provefarma', nombre: 'Provefarma', ordenColumna: 1, prioridadNombre: 1 },
  { clave: 'mediven', nombre: 'Mediven', ordenColumna: 2, prioridadNombre: 4 },
  { clave: 'drogueria toledo', nombre: 'Droguería Toledo', ordenColumna: 3, prioridadNombre: 2 },
  { clave: 'llacolen', nombre: 'Llacolen', ordenColumna: 4, prioridadNombre: 3 },
];

/**
 * Normaliza el nombre de una droguería quitando tildes y espacios extra para comparaciones seguras.
 */
function normalizarClaveDrogueria(nombre) {
  return String(nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Identifica si el nombre de una droguería corresponde a alguno de los proveedores principales del catálogo.
 */
function buscarDrogueriaCanonica(nombre) {
  const clave = normalizarClaveDrogueria(nombre);
  if (!clave) return null;

  const exacta = DROGUERIAS_CANONICAS.find((d) => d.clave === clave);
  if (exacta) return exacta;

  if (clave.includes('llacolen')) {
    return DROGUERIAS_CANONICAS.find((d) => d.clave === 'llacolen');
  }
  if (clave.includes('toledo')) {
    return DROGUERIAS_CANONICAS.find((d) => d.clave === 'drogueria toledo');
  }
  if (clave.includes('provefarma')) {
    return DROGUERIAS_CANONICAS.find((d) => d.clave === 'provefarma');
  }
  if (clave.includes('mediven')) {
    return DROGUERIAS_CANONICAS.find((d) => d.clave === 'mediven');
  }

  return null;
}

/**
 * Codifica de forma segura el nombre de archivo de una imagen local para soportar caracteres como %, + o #.
 */
function normalizarRutaImagen(ruta) {
  if (!ruta) return null;
  const texto = String(ruta).trim();
  if (!texto) return null;

  if (texto.startsWith(PREFIJO_IMG_WEB)) {
    const crudo = texto.slice(PREFIJO_IMG_WEB.length);
    let decodificado = crudo;
    try {
      decodificado = decodeURIComponent(crudo);
    } catch {
      decodificado = crudo;
    }
    return `${PREFIJO_IMG_WEB}${encodeURIComponent(decodificado)}`;
  }

  return texto;
}

/**
 * Extrae los códigos de barra individuales desde un campo que puede traer uno o varios separados por coma.
 */
function extraerCodigos(codigoBarra) {
  if (!codigoBarra) return [];
  return String(codigoBarra)
    .split(/[,;/]+/)
    .map((c) => c.trim())
    .filter((c) => c.length >= 4);
}

/**
 * Normaliza un código de barra para comparación entre droguerías (ej. ceros a la izquierda en EAN/UPC).
 */
function canonizarCodigo(codigo) {
  const limpio = String(codigo || '').trim();
  if (/^\d{8,}$/.test(limpio)) {
    return limpio.replace(/^0+/, '') || limpio;
  }
  return limpio.toLowerCase();
}

/**
 * Normaliza un nombre para agrupar únicamente cuando un producto no tiene código de barra.
 */
function canonizarNombre(nombre) {
  return String(nombre || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Busca si existe una imagen en disco para alguno de los códigos de barra o nombres del grupo.
 */
function resolverImagenEnDisco(codigos, nombres = []) {
  const candidatos = [...codigos, ...nombres];
  for (const item of candidatos) {
    const limpio = String(item || '')
      .trim()
      .replace(/[<>:"/\\|?*]+/g, '_')
      .slice(0, 120);
    if (!limpio) continue;
    const rutaCandidata = path.join(IMG_DIR, `${limpio}.jpg`);
    if (fs.existsSync(rutaCandidata)) {
      return normalizarRutaImagen(`${PREFIJO_IMG_WEB}${limpio}.jpg`);
    }
  }
  return null;
}

/**
 * Devuelve la cantidad total de productos registrados en MariaDB.
 */
async function contarProductos() {
  const [rows] = await pool.query('SELECT COUNT(*) AS total FROM productos');
  return Number(rows[0]?.total || 0);
}

/**
 * Obtiene la lista ordenada de droguerías registradas para construir las columnas del catálogo comparativo,
 * asegurando la presencia y formato de Provefarma, Mediven, Droguería Toledo y Llacolen.
 */
async function listarDroguerias() {
  const [rows] = await pool.query(
    'SELECT id_drogueria, nombre FROM droguerias ORDER BY id_drogueria ASC'
  );

  const conteoPorClaveCanonica = new Map();
  for (const r of rows) {
    const can = buscarDrogueriaCanonica(r.nombre);
    if (can) {
      conteoPorClaveCanonica.set(can.clave, (conteoPorClaveCanonica.get(can.clave) || 0) + 1);
    }
  }

  const clavesPresentes = new Set();
  const lista = rows.map((r) => {
    const can = buscarDrogueriaCanonica(r.nombre);
    if (can) {
      clavesPresentes.add(can.clave);
    }
    const usarNombreCanonico = can && conteoPorClaveCanonica.get(can.clave) === 1;
    return {
      id_drogueria: Number(r.id_drogueria),
      nombre: usarNombreCanonico ? can.nombre : String(r.nombre || '').trim(),
      _orden: can ? can.ordenColumna : 99,
    };
  });

  for (const can of DROGUERIAS_CANONICAS) {
    if (!clavesPresentes.has(can.clave)) {
      lista.push({
        id_drogueria: -can.ordenColumna,
        nombre: can.nombre,
        _orden: can.ordenColumna,
      });
    }
  }

  lista.sort((a, b) => {
    if (a._orden !== b._orden) return a._orden - b._orden;
    return a.id_drogueria - b.id_drogueria;
  });

  return lista.map(({ id_drogueria, nombre }) => ({ id_drogueria, nombre }));
}

/**
 * Busca productos por nombre o código de barra, expande coincidencias entre todas las droguerías
 * que compartan código de barra, los agrupa por producto y los ordena de menor a mayor precio.
 */
async function buscarProductos(query, limite = 200) {
  const droguerias = await listarDroguerias();
  const termino = String(query || '').trim();

  if (!termino) {
    return { droguerias, resultados: [] };
  }

  const tokens = termino.split(/\s+/).filter(Boolean);
  const condiciones = tokens.map(() => '(p.nombre LIKE ? OR p.codigo_barra LIKE ?)');
  const parametros = [];
  for (const tk of tokens) {
    const patron = `%${tk}%`;
    parametros.push(patron, patron);
  }

  const [coincidenciasBase] = await pool.query(
    `SELECT
       p.id_producto,
       p.id_drogueria,
       p.nombre,
       p.codigo_barra,
       DATE_FORMAT(p.fecha_vencimiento, '%Y-%m-%d') AS fecha_vencimiento,
       p.precio,
       p.imagen_local
     FROM productos p
     WHERE ${condiciones.join(' AND ')}
     ORDER BY (p.precio IS NULL) ASC, p.precio ASC, p.nombre ASC
     LIMIT 1000`,
    parametros
  );

  if (coincidenciasBase.length === 0) {
    return { droguerias, resultados: [] };
  }

  // Reunir códigos de barra encontrados para traer el mismo producto en las demás droguerías
  const variantesCodigo = new Set();
  const codigosCanonicosBuscados = new Set();

  for (const fila of coincidenciasBase) {
    for (const cod of extraerCodigos(fila.codigo_barra)) {
      variantesCodigo.add(cod);
      const sinCeros = cod.replace(/^0+/, '');
      if (sinCeros && sinCeros !== cod) {
        variantesCodigo.add(sinCeros);
      } else if (/^\d{12}$/.test(cod)) {
        variantesCodigo.add(`0${cod}`);
      }
      codigosCanonicosBuscados.add(canonizarCodigo(cod));
    }
  }

  const mapaFilas = new Map();
  for (const fila of coincidenciasBase) {
    mapaFilas.set(fila.id_producto, fila);
  }

  if (variantesCodigo.size > 0) {
    const listaVariantes = Array.from(variantesCodigo).slice(0, 800);
    const [hermanosExactos] = await pool.query(
      `SELECT
         p.id_producto,
         p.id_drogueria,
         p.nombre,
         p.codigo_barra,
         DATE_FORMAT(p.fecha_vencimiento, '%Y-%m-%d') AS fecha_vencimiento,
         p.precio,
         p.imagen_local
       FROM productos p
       WHERE p.codigo_barra IN (?)`,
      [listaVariantes]
    );

    for (const fila of hermanosExactos) {
      mapaFilas.set(fila.id_producto, fila);
    }

    // Revisar filas con múltiples códigos separados por coma
    const [filasMultiCodigo] = await pool.query(
      `SELECT
         p.id_producto,
         p.id_drogueria,
         p.nombre,
         p.codigo_barra,
         DATE_FORMAT(p.fecha_vencimiento, '%Y-%m-%d') AS fecha_vencimiento,
         p.precio,
         p.imagen_local
       FROM productos p
       WHERE p.codigo_barra LIKE '%,%'`
    );

    for (const fila of filasMultiCodigo) {
      if (mapaFilas.has(fila.id_producto)) continue;
      const comparte = extraerCodigos(fila.codigo_barra).some((c) =>
        codigosCanonicosBuscados.has(canonizarCodigo(c))
      );
      if (comparte) {
        mapaFilas.set(fila.id_producto, fila);
      }
    }
  }

  const todasLasFilas = Array.from(mapaFilas.values());

  // Agrupación mediante Union-Find por códigos de barra canónicos (o nombre si no posee código)
  const padre = todasLasFilas.map((_, i) => i);
  function find(i) {
    while (padre[i] !== i) {
      padre[i] = padre[padre[i]];
      i = padre[i];
    }
    return i;
  }
  function union(a, b) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) padre[rb] = ra;
  }

  const indicePorClave = new Map();
  todasLasFilas.forEach((fila, idx) => {
    const codigos = extraerCodigos(fila.codigo_barra);
    if (codigos.length > 0) {
      for (const cod of codigos) {
        const clave = `ean:${canonizarCodigo(cod)}`;
        if (indicePorClave.has(clave)) {
          union(indicePorClave.get(clave), idx);
        } else {
          indicePorClave.set(clave, idx);
        }
      }
    } else {
      const claveNombre = `nom:${canonizarNombre(fila.nombre)}`;
      if (indicePorClave.has(claveNombre)) {
        union(indicePorClave.get(claveNombre), idx);
      } else {
        indicePorClave.set(claveNombre, idx);
      }
    }
  });

  const gruposMap = new Map();
  todasLasFilas.forEach((fila, idx) => {
    const raiz = find(idx);
    if (!gruposMap.has(raiz)) {
      gruposMap.set(raiz, []);
    }
    gruposMap.get(raiz).push(fila);
  });

  // Prioridad de nombre legible por droguería (Provefarma > Droguería Toledo > Llacolen > Mediven)
  const prioridadNombre = {};
  for (const d of droguerias) {
    const can = buscarDrogueriaCanonica(d.nombre);
    prioridadNombre[d.id_drogueria] = can ? can.prioridadNombre : 50;
  }

  const productosAgrupados = [];
  for (const filasGrupo of gruposMap.values()) {
    const ordenadasNombre = [...filasGrupo].sort((a, b) => {
      const pa = prioridadNombre[a.id_drogueria] || 99;
      const pb = prioridadNombre[b.id_drogueria] || 99;
      if (pa !== pb) return pa - pb;
      return String(b.nombre || '').length - String(a.nombre || '').length;
    });

    const nombrePrincipal = ordenadasNombre[0]?.nombre || '-';

    let imagen = null;
    const codigosGrupo = [];
    const nombresGrupo = [];
    for (const f of ordenadasNombre) {
      if (!imagen && f.imagen_local) {
        imagen = normalizarRutaImagen(f.imagen_local);
      }
      if (f.nombre && !nombresGrupo.includes(f.nombre)) {
        nombresGrupo.push(f.nombre);
      }
      for (const c of extraerCodigos(f.codigo_barra)) {
        if (!codigosGrupo.includes(c)) codigosGrupo.push(c);
      }
    }
    if (!imagen && (codigosGrupo.length > 0 || nombresGrupo.length > 0)) {
      imagen = resolverImagenEnDisco(codigosGrupo, nombresGrupo);
    }

    const drogueriasData = {};
    let precioMinimo = null;

    for (const f of filasGrupo) {
      const precioNum =
        f.precio !== null && f.precio !== undefined && !Number.isNaN(Number(f.precio))
          ? Number(f.precio)
          : null;

      if (precioNum !== null && (precioMinimo === null || precioNum < precioMinimo)) {
        precioMinimo = precioNum;
      }

      const actual = drogueriasData[f.id_drogueria];
      const debeReemplazar =
        !actual ||
        (precioNum !== null && (actual.precio === null || precioNum < actual.precio));

      if (debeReemplazar) {
        drogueriasData[f.id_drogueria] = {
          id_producto: f.id_producto,
          precio: precioNum,
          fecha_vencimiento: f.fecha_vencimiento || null,
          codigo_barra: f.codigo_barra || null,
        };
      }
    }

    productosAgrupados.push({
      id_grupo: ordenadasNombre[0].id_producto,
      nombre: nombrePrincipal,
      imagen_local: imagen,
      precio_minimo: precioMinimo,
      droguerias: drogueriasData,
    });
  }

  // Ordenar siempre desde el menor precio hasta el más caro
  productosAgrupados.sort((a, b) => {
    const aSinPrecio = a.precio_minimo === null ? 1 : 0;
    const bSinPrecio = b.precio_minimo === null ? 1 : 0;
    if (aSinPrecio !== bSinPrecio) return aSinPrecio - bSinPrecio;
    if (a.precio_minimo !== b.precio_minimo) {
      return a.precio_minimo - b.precio_minimo;
    }
    return a.nombre.localeCompare(b.nombre, 'es');
  });

  return {
    droguerias,
    resultados: productosAgrupados.slice(0, Number(limite)),
  };
}

module.exports = {
  contarProductos,
  listarDroguerias,
  buscarProductos,
};
