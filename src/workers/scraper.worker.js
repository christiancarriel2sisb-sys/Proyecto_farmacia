const {
  extraerCatalogoProvefarma,
  obtenerContextoAutenticado,
  descargarImagenProducto,
} = require('../adapters/provefarma.adapter');
const {
  guardarProductosEnMemoria,
  obtenerTodosLosProductos,
} = require('../models/producto.model');

/**
 * Orquesta la extracción del catálogo de Provefarma, descarga sus imágenes locales
 * en public/img/medicamentos/ y guarda el lote completo en memoria RAM.
 */
async function ejecutarScrapingProvefarma(categoryUrl, maxPaginas = 5) {
  const productos = await extraerCatalogoProvefarma(categoryUrl, maxPaginas);
  const { browser, context } = await obtenerContextoAutenticado();

  const productosConImagen = [];

  try {
    for (const prod of productos) {
      const nombreArchivo =
        Array.isArray(prod.codigos_barra) && prod.codigos_barra.length > 0
          ? prod.codigos_barra[0]
          : prod.nombre;

      const imagen_local = await descargarImagenProducto(
        context,
        prod.imagen_url,
        nombreArchivo
      );

      productosConImagen.push({
        nombre: prod.nombre,
        codigos_barra: prod.codigos_barra,
        precio: prod.precio,
        fecha_vencimiento: prod.fecha_vencimiento,
        imagen_local,
      });
    }
  } finally {
    await browser.close();
  }

  guardarProductosEnMemoria(productosConImagen);
  const totalEnMemoria = obtenerTodosLosProductos().length;
  console.log(`Total de productos almacenados en memoria: ${totalEnMemoria}`);

  return productosConImagen;
}

module.exports = {
  ejecutarScrapingProvefarma,
};
