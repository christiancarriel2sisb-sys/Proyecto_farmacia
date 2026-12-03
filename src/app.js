const path = require('path');
const fastify = require('fastify')({ logger: true });
const { server } = require('./config/env');
const { pool, dbConfig } = require('./config/db');
const { ejecutarScrapingProvefarma } = require('./workers/scraper.worker');
const { buscarProductos, obtenerTodosLosProductos } = require('./models/producto.model');

const URL_CATALOGO_PROVEFARMA =
  'https://b2b.provefarma.cl/category/medicamentos/0ZG5d000000XZAMGA4';

const estadoScraper = {
  cargando: false,
  total: 0,
  error: null,
};

// Registrar plugins base (CORS y archivos estáticos de la carpeta public/)
fastify.register(require('@fastify/cors'));
fastify.register(require('@fastify/static'), {
  root: path.join(__dirname, '..', 'public'),
  prefix: '/',
});

// Endpoint de SOLO CONSULTA (GET): Obtiene la lista de bases de datos del servidor
fastify.get('/api/databases', async (request, reply) => {
  try {
    const [rows] = await pool.query('SHOW DATABASES');
    const databases = rows.map((fila) => Object.values(fila)[0]);

    return {
      ok: true,
      mensaje: 'Conectado correctamente a la base de datos (Modo Solo Consulta)',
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
      servidor: dbConfig.host,
      puerto: dbConfig.port,
      usuario: dbConfig.user,
      error: error.message,
      codigo: error.code,
    };
  }
});



// Endpoint de estado del catálogo en memoria RAM
fastify.get('/api/estado-catalogo', async () => {
  return {
    ok: true,
    cargando: estadoScraper.cargando,
    total: obtenerTodosLosProductos().length,
    error: estadoScraper.error,
  };
});

// Endpoint de BÚSQUEDA EN TIEMPO REAL (GET): Filtra en RAM por nombre o código de barras
fastify.get('/api/buscar', async (request) => {
  const termino = String(request.query.q || '').trim();

  if (!termino) {
    return {
      ok: true,
      termino: '',
      total: 0,
      resultados: [],
    };
  }

  const resultados = buscarProductos(termino);
  return {
    ok: true,
    termino,
    total: resultados.length,
    resultados,
  };
});

// Función que arranca el servidor web, verifica MariaDB y ejecuta el scraper en memoria
const start = async () => {
  try {
    await fastify.listen({ port: server.port, host: '0.0.0.0' });
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }

  // Consulta automática al encender el servidor para mostrar las BDs en la terminal
  try {
    const [rows] = await pool.query('SHOW DATABASES');
    const databases = rows.map((fila) => Object.values(fila)[0]);
    console.log('\n============================================================');
    console.log(`CONEXION EXITOSA A MARIADB (${dbConfig.host}:${dbConfig.port} - Usuario: ${dbConfig.user})`);
    console.log(`Bases de datos encontradas (${databases.length}):`);
    databases.forEach((dbName, index) => {
      console.log(`   ${index + 1}. ${dbName}`);
    });
    console.log('============================================================\n');
  } catch (dbErr) {
    console.error('\n============================================================');
    console.error(`ERROR DE CONEXION A MARIADB (${dbConfig.host}:${dbConfig.port}): ${dbErr.message}`);
    console.error('============================================================\n');
  }

  // Ejecutar scraper de Provefarma apenas encienda el servidor para poblar la memoria RAM
  estadoScraper.cargando = true;
  estadoScraper.error = null;
  console.log('Iniciando scraping inicial de Provefarma en segundo plano...');

  ejecutarScrapingProvefarma(URL_CATALOGO_PROVEFARMA, 50)
    .then((productos) => {
      estadoScraper.cargando = false;
      estadoScraper.total = productos.length;
      console.log(`Catálogo listo en memoria: ${estadoScraper.total} medicamentos disponibles para búsqueda.`);
    })
    .catch((scraperErr) => {
      estadoScraper.cargando = false;
      estadoScraper.error = scraperErr.message;
      console.error('Error al ejecutar el scraper inicial de Provefarma:', scraperErr.message);
    });
};

start();
