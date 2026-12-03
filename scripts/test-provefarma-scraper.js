const { extraerCatalogoProvefarma } = require('../src/adapters/provefarma.adapter');

const CATEGORY_URL = 'https://b2b.provefarma.cl/category/medicamentos/0ZG5d000000XZAMGA4';

async function main() {
  console.log('Iniciando extracción de prueba (máximo 2 páginas)...');
  const productos = await extraerCatalogoProvefarma(CATEGORY_URL, 2);

  console.log(`\nTotal de medicamentos extraídos: ${productos.length}`);
  console.log('\nPrimeros 3 productos normalizados:');
  console.log(JSON.stringify(productos.slice(0, 3), null, 2));
}

main().catch((err) => {
  console.error('Error en test-provefarma-scraper:', err);
  process.exit(1);
});
