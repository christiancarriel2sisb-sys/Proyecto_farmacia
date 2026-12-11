const path = require('path');
const fastify = require('fastify')({ logger: true });
const { server } = require('./config/env');
const { pool, dbConfig } = require('./config/db');
const { buscarProductos, contarProductos, listarDroguerias } = require('./models/producto.model');
const pedidoRoutes = require('./routes/pedido.routes');

// Registrar plugins base (CORS y archivos estáticos de la carpeta public/)
fastify.register(require('@fastify/cors'));
fastify.register(require('@fastify/static'), {
  root: path.join(__dirname, '..', 'public'),
  prefix: '/',
});
fastify.register(pedidoRoutes);

// Lista las droguerías registradas para construir las columnas de la tabla
fastify.get('/api/droguerias', async (request, reply) => {
  try {
    const droguerias = await listarDroguerias();
    return { ok: true, droguerias };
  } catch (error) {
    reply.code(500);
    return {
      ok: false,
      mensaje: 'Error al consultar droguerías',
      error: error.message,
    };
  }
});

// Endpoint de BÚSQUEDA EN TIEMPO REAL (GET): Consulta por nombre o código de barra y agrupa por droguerías
fastify.get('/api/buscar', async (request, reply) => {
  const termino = String(request.query.q || '').trim();

  if (!termino) {
    try {
      const droguerias = await listarDroguerias();
      return {
        ok: true,
        termino: '',
        droguerias,
        total: 0,
        resultados: [],
      };
    } catch {
      return {
        ok: true,
        termino: '',
        droguerias: [],
        total: 0,
        resultados: [],
      };
    }
  }

  try {
    const { droguerias, resultados } = await buscarProductos(termino);
    return {
      ok: true,
      termino,
      droguerias,
      total: resultados.length,
      resultados,
    };
  } catch (error) {
    reply.code(500);
    return {
      ok: false,
      mensaje: 'Error al consultar productos en MariaDB',
      error: error.message,
    };
  }
});

// Endpoint auxiliar de diagnóstico de bases de datos
fastify.get('/api/databases', async (request, reply) => {
  try {
    const [rows] = await pool.query('SHOW DATABASES');
    const databases = rows.map((fila) => Object.values(fila)[0]);

    return {
      ok: true,
      servidor: dbConfig.host,
      puerto: dbConfig.port,
      usuario: dbConfig.user,
      total: databases.length,
      databases,
    };
  } catch (error) {
    reply.code(500);
    return {
      ok: false,
      mensaje: 'No se pudo conectar a la base de datos',
      error: error.message,
    };
  }
});

// Arranca el servidor web y verifica conexión con MariaDB en consola
const start = async () => {
  try {
    await fastify.listen({ port: server.port, host: '0.0.0.0' });
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }

  try {
    const total = await contarProductos();
    console.log('\n============================================================');
    console.log(`CONEXION EXITOSA A MARIADB (${dbConfig.host}:${dbConfig.port} - Usuario: ${dbConfig.user})`);
    console.log(`Productos disponibles en catálogo: ${total}`);
    console.log('============================================================\n');
  } catch (dbErr) {
    console.error('\n============================================================');
    console.error(`ERROR DE CONEXION A MARIADB (${dbConfig.host}:${dbConfig.port}): ${dbErr.message}`);
    console.error('============================================================\n');
  }
};

start();
