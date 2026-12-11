const { generarExcelPedidoDrogueria } = require('../services/pedidoExcel.service');

/**
 * Controlador HTTP para generar y descargar el archivo Excel (.xlsx) del pedido de una droguería.
 */
async function descargarExcelPedidoController(request, reply) {
  try {
    const body = request.body || {};
    const nombreDrogueria = String(body.nombre_drogueria || body.drogueria || '').trim();
    const items = Array.isArray(body.items) ? body.items : [];

    if (!nombreDrogueria) {
      return reply.code(400).send({
        ok: false,
        mensaje: 'Debe indicar el nombre de la droguería para generar el pedido.',
      });
    }

    if (items.length === 0) {
      return reply.code(400).send({
        ok: false,
        mensaje: `No hay medicamentos seleccionados en el carrito para ${nombreDrogueria}.`,
      });
    }

    const { buffer, nombreArchivo } = await generarExcelPedidoDrogueria({
      nombreDrogueria,
      items,
    });

    reply
      .header(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      )
      .header(
        'Content-Disposition',
        `attachment; filename="${nombreArchivo}"; filename*=UTF-8''${encodeURIComponent(nombreArchivo)}`
      )
      .header('Content-Length', buffer.length);

    return reply.send(buffer);
  } catch (error) {
    const status = error.statusCode || 500;
    return reply.code(status).send({
      ok: false,
      mensaje: error.message || 'Error al generar el archivo Excel del pedido.',
    });
  }
}

module.exports = {
  descargarExcelPedidoController,
};
