const { ejecutarScrapingMediven } = require('../src/workers/scraper.worker');
const { pool } = require('../src/config/db');

async function main() {
  try {
    await ejecutarScrapingMediven();
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('\nError al ejecutar el scraper de Mediven:', err.message);
  process.exit(1);
});
