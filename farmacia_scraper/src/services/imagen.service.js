const fs = require('fs');
const path = require('path');

const IMG_MEDICAMENTOS_DIR = path.join(
  __dirname,
  '..',
  '..',
  '..',
  'farmacia_web',
  'public',
  'img',
  'medicamentos'
);

/**
 * Verifica si un buffer descargado o existente corresponde a XML/SVG/HTML en lugar de una foto real.
 */
function esArchivoNoRaster(buffer) {
  if (!buffer || buffer.length < 32) return true;
  const cabecera = buffer.subarray(0, 64).toString('utf8').trimStart();
  return (
    cabecera.startsWith('<?xml') ||
    cabecera.startsWith('<svg') ||
    cabecera.startsWith('<!DOCTYPE') ||
    cabecera.startsWith('<html')
  );
}

/**
 * Función global para descargar la imagen real de un medicamento en public/img/medicamentos/<nombreArchivo>.jpg.
 * Omite la descarga si ya existe una foto válida en disco (compartida entre todas las droguerías).
 */
async function descargarImagenProducto(context, imagenUrl, nombreArchivo) {
  if (!nombreArchivo) {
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
    try {
      const existente = fs.readFileSync(rutaDisco);
      if (!esArchivoNoRaster(existente)) {
        return rutaRelativa;
      }
      fs.unlinkSync(rutaDisco);
    } catch {
      // Continuar con la descarga si no se pudo leer el archivo previo
    }
  }

  if (!imagenUrl) {
    return null;
  }

  try {
    const response = await context.request.get(imagenUrl, { timeout: 15000 });
    if (!response.ok()) {
      return null;
    }

    const contentType = String(response.headers()['content-type'] || '').toLowerCase();
    if (!contentType.startsWith('image/') || contentType.includes('svg')) {
      return null;
    }

    const buffer = await response.body();
    if (esArchivoNoRaster(buffer)) {
      return null;
    }

    fs.writeFileSync(rutaDisco, buffer);
    return rutaRelativa;
  } catch {
    return null;
  }
}

module.exports = {
  IMG_MEDICAMENTOS_DIR,
  esArchivoNoRaster,
  descargarImagenProducto,
};
