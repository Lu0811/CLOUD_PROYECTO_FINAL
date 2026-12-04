import mysql from 'mysql2/promise'
import { readFileSync } from 'node:fs'
import './env.js'

// DATABASE_URL tiene prioridad (formato cloud: mysql://user:pass@host:port/db).
// Si no está, se usan las variables separadas DB_HOST, DB_USER, etc. (modo local).
function buildPoolConfig() {
  const dbUrl = process.env.DATABASE_URL
  if (dbUrl) {
    const url = new URL(dbUrl)
    return {
      host: url.hostname,
      port: parseInt(url.port || '3306', 10),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: url.pathname.replace(/^\//, ''),
      ssl: url.searchParams.get('ssl') === 'true' ? {
        ca: process.env.DB_SSL_CA_PATH ? readFileSync(process.env.DB_SSL_CA_PATH) : undefined,
        rejectUnauthorized: true,
        verifyIdentity: true
      } : undefined
    }
  }
  return {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'sistema_rrhh'
  }
}

const pool = mysql.createPool({
  ...buildPoolConfig(),
  waitForConnections: true,
  connectionLimit: parseInt(process.env.DB_POOL_SIZE || '10', 10),
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
  dateStrings: true
})

// Función helper para ejecutar consultas de forma sencilla.
// No se registran los parámetros: pueden contener fotos, plantillas biométricas,
// hashes o datos personales.
export async function query(sql, params = []) {
  try {
    const [rows] = await pool.query(sql, params)
    return rows
  } catch (error) {
    console.error(`Error en consulta MySQL (${error.code || 'sin código'}): ${error.message}`)
    console.error('SQL:', String(sql).replace(/\s+/g, ' ').trim().slice(0, 300))
    throw error
  }
}

/**
 * Ejecuta fn dentro de una transacción. fn recibe un ejecutor `q(sql, params)`
 * ligado a la misma conexión. Si fn lanza, se revierte todo.
 */
export async function withTransaction(fn) {
  const connection = await pool.getConnection()
  const q = async (sql, params = []) => {
    const [rows] = await connection.query(sql, params)
    return rows
  }
  try {
    await connection.beginTransaction()
    const result = await fn(q)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback().catch(() => undefined)
    throw error
  } finally {
    connection.release()
  }
}

// Probar conexión inicial
export async function testConnection() {
  try {
    const connection = await pool.getConnection()
    const dbName = process.env.DATABASE_URL
      ? new URL(process.env.DATABASE_URL).pathname.replace(/^\//, '')
      : (process.env.DB_NAME || 'sistema_rrhh')
    console.log(`[MySQL] Conexión exitosa a la base de datos "${dbName}"`)
    connection.release()
    return true
  } catch (error) {
    console.warn(`[MySQL Alerta] No se pudo conectar a MySQL: ${error.message}`)
    return false
  }
}

export default pool
