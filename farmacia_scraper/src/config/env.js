require('dotenv').config();

const server = {
  port: Number(process.env.PORT) || 3000,
};

const db = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || undefined,
};

const provefarma = {
  url: process.env.PROVEFARMA_URL || '',
  user: process.env.PROVEFARMA_USER || '',
  pass: process.env.PROVEFARMA_PASS || '',
};

const mediven = {
  url: process.env.MEDIVEN_URL || '',
  user: process.env.MEDIVEN_USER || '',
  pass: process.env.MEDIVEN_PASS || '',
};

const drogueriatoledo = {
  url: (process.env.DROGUERIATOLEDO_URL || '').trim(),
  user: (process.env.DROGUERIATOLEDO_USER || '').trim(),
  pass: (process.env.DROGUERIATOLEDO_PASS || '').trim(),
};

const llacolen = {
  url: (process.env.LLACOLEN_URL || '').trim(),
  user: (process.env.LLACOLEN_USER || '').trim(),
  pass: (process.env.LLACOLEN_PASS || '').trim(),
};

module.exports = {
  server,
  db,
  provefarma,
  mediven,
  drogueriatoledo,
  llacolen,
};
