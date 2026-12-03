// Almacenamiento temporal en memoria RAM (sin SQL / sin db.js)
const catalogoMemoria = new Map();

/**
 * Guarda o actualiza un lote de productos normalizados en memoria RAM,
 * indexados por su primer código EAN válido (o nombre normalizado como respaldo).
 */
function guardarProductosEnMemoria(productos) {
  if (!Array.isArray(productos)) {
    return 0;
  }

  for (const prod of productos) {
    if (!prod) continue;

    const eanValido =
      Array.isArray(prod.codigos_barra) && prod.codigos_barra.length > 0
        ? String(prod.codigos_barra[0]).trim()
        : '';

    const nombreNormalizado = String(prod.nombre || '')
      .trim()
      .toLowerCase();

    const clave = eanValido || nombreNormalizado;
    if (!clave) continue;

    catalogoMemoria.set(clave, {
      nombre: prod.nombre || null,
      codigos_barra: Array.isArray(prod.codigos_barra) ? prod.codigos_barra : [],
      precio: prod.precio ?? null,
      fecha_vencimiento: prod.fecha_vencimiento ?? null,
      imagen_local: prod.imagen_local ?? null,
    });
  }

  return catalogoMemoria.size;
}

/**
 * Devuelve todos los productos almacenados actualmente en memoria RAM.
 */
function obtenerTodosLosProductos() {
  return Array.from(catalogoMemoria.values());
}

/**
 * Busca productos en memoria RAM por coincidencia parcial en el nombre (case-insensitive)
 * o coincidencia exacta dentro del arreglo codigos_barra.
 */
function buscarProductos(query) {
  const termino = String(query || '').trim();
  if (!termino) {
    return obtenerTodosLosProductos();
  }

  const terminoLower = termino.toLowerCase();

  return obtenerTodosLosProductos().filter((prod) => {
    const coincideNombre =
      typeof prod.nombre === 'string' &&
      prod.nombre.toLowerCase().includes(terminoLower);

    const coincideEan =
      Array.isArray(prod.codigos_barra) &&
      prod.codigos_barra.includes(termino);

    return coincideNombre || coincideEan;
  });
}

module.exports = {
  guardarProductosEnMemoria,
  obtenerTodosLosProductos,
  buscarProductos,
};
