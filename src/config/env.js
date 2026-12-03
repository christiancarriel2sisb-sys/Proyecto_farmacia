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

module.exports = {
  server,
  db,
  provefarma,
};
