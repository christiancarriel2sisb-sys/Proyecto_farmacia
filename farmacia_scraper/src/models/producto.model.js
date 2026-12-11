const { pool } = require('../config/db');

/**
 * Obtiene el id_drogueria por nombre o la crea si aún no existe en la tabla droguerias.
 */
async function obtenerOCrearDrogueria(nombreDrogueria = 'Provefarma', dbConn = pool) {
  const nombre = String(nombreDrogueria).trim();
  const [rows] = await dbConn.query(
    'SELECT id_drogueria FROM droguerias WHERE nombre = ? LIMIT 1',
    [nombre]
  );

  if (rows.length > 0) {
    return rows[0].id_drogueria;
  }

  const [result] = await dbConn.query(
    'INSERT INTO droguerias (nombre) VALUES (?) ON DUPLICATE KEY UPDATE id_drogueria = LAST_INSERT_ID(id_drogueria)',
    [nombre]
  );
  return result.insertId;
}

/**
 * Devuelve la cantidad total de productos registrados en MariaDB.
 */
async function contarProductos() {
  const [rows] = await pool.query('SELECT COUNT(*) AS total FROM productos');
  return Number(rows[0]?.total || 0);
}

/**
 * Guarda o actualiza en MariaDB el lote de productos extraídos por el scraper
 * dentro de una transacción asociada a la droguería indicada.
 */
async function guardarProductos(productos, nombreDrogueria = 'Provefarma') {
  if (!Array.isArray(productos) || productos.length === 0) {
    return contarProductos();
  }

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();
    const idDrogueria = await obtenerOCrearDrogueria(nombreDrogueria, conn);

    for (const prod of productos) {
      if (!prod) continue;

      const nombre = String(prod.nombre || '').trim().slice(0, 255);
      if (!nombre) continue;

      let codigoBarra = null;
      if (Array.isArray(prod.codigos_barra) && prod.codigos_barra.length > 0) {
        codigoBarra = prod.codigos_barra.join(', ').trim().slice(0, 150) || null;
      } else if (prod.codigo_barra) {
        codigoBarra = String(prod.codigo_barra).trim().slice(0, 150) || null;
      }

      const fechaVencimiento = prod.fecha_vencimiento || null;
      const precio =
        prod.precio !== null && prod.precio !== undefined && !Number.isNaN(Number(prod.precio))
          ? Number(prod.precio)
          : null;
      const imagenLocal = prod.imagen_local ? String(prod.imagen_local).slice(0, 255) : null;

      let existentes = [];
      if (codigoBarra) {
        [existentes] = await conn.query(
          'SELECT id_producto FROM productos WHERE id_drogueria = ? AND codigo_barra = ? LIMIT 1',
          [idDrogueria, codigoBarra]
        );
      } else {
        [existentes] = await conn.query(
          'SELECT id_producto FROM productos WHERE id_drogueria = ? AND codigo_barra IS NULL AND nombre = ? LIMIT 1',
          [idDrogueria, nombre]
        );
      }

      if (existentes.length > 0) {
        await conn.query(
          `UPDATE productos
           SET nombre = ?, fecha_vencimiento = ?, precio = ?, imagen_local = ?
           WHERE id_producto = ?`,
          [nombre, fechaVencimiento, precio, imagenLocal, existentes[0].id_producto]
        );
      } else {
        await conn.query(
          `INSERT INTO productos (id_drogueria, nombre, codigo_barra, fecha_vencimiento, precio, imagen_local)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [idDrogueria, nombre, codigoBarra, fechaVencimiento, precio, imagenLocal]
        );
      }
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  return contarProductos();
}

module.exports = {
  obtenerOCrearDrogueria,
  guardarProductos,
  contarProductos,
};
