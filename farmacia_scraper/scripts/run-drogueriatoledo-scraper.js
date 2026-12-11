const { ejecutarScrapingDrogueriaToledo } = require('../src/workers/scraper.worker');
const { pool } = require('../src/config/db');

async function main() {
  try {
    await ejecutarScrapingDrogueriaToledo();
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('\nError al ejecutar el scraper de Droguería Toledo:', err.message);
  process.exit(1);
});
