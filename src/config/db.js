const mysql = require('mysql2/promise');
const { db } = require('./env');

// Configuración de conexión tomada desde el objeto db en env.js
const dbConfig = {
  host: db.host,
  port: db.port,
  user: db.user,
  password: db.password,
  database: db.database,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
};

// Pool de conexiones hacia MariaDB / MySQL
const pool = mysql.createPool(dbConfig);

module.exports = {
  pool,
  dbConfig,
};
