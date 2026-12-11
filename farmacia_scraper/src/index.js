const { pool, dbConfig } = require('./config/db');
const { ejecutarScrapingProvefarma } = require('./workers/scraper.worker');
const { contarProductos } = require('./models/producto.model');

const URL_CATALOGO_PROVEFARMA =
  'https://b2b.provefarma.cl/category/medicamentos/0ZG5d000000XZAMGA4';

async function main() {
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
    throw dbErr;
  }

  console.log('Iniciando scraping de Provefarma hacia MariaDB...');
  await ejecutarScrapingProvefarma(URL_CATALOGO_PROVEFARMA, 300);
  const total = await contarProductos();
  console.log(`Catálogo actualizado en MariaDB: ${total} medicamentos disponibles.`);
}

main()
  .catch((err) => {
    console.error('Error en farmacia_scraper:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
