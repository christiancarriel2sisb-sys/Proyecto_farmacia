const { descargarExcelPedidoController } = require('../controllers/pedido.controller');

/**
 * Rutas asociadas a la generación y exportación de pedidos desde el carrito.
 */
async function pedidoRoutes(fastify) {
  fastify.post('/api/pedidos/excel', descargarExcelPedidoController);
}

module.exports = pedidoRoutes;
