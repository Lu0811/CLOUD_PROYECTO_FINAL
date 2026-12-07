/**
 * Entorno de pruebas. Debe importarse ANTES que cualquier módulo de src/.
 *
 * - Usa las credenciales de MySQL de backend/.env pero SIEMPRE una base distinta,
 *   cuyo nombre debe terminar en "_test". Nunca toca la base de desarrollo/producción.
 * - Reconstruye la base de prueba desde database/schema.sql + database/migrations/*.sql.
 */
import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import mysql from 'mysql2/promise'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const backendDir = path.resolve(__dirname, '../..')
const repoDir = path.resolve(backendDir, '..')

dotenv.config({ path: path.join(backendDir, '.env') })

export const TEST_DB = process.env.TEST_DB_NAME || 'sistema_rrhh_test'
if (!TEST_DB.endsWith('_test')) {
  throw new Error(`Por seguridad, la base de pruebas debe terminar en "_test" (recibido: ${TEST_DB})`)
}

process.env.NODE_ENV = 'test'
process.env.DB_NAME = TEST_DB
process.env.JWT_SECRET = 'test-secret-solo-para-pruebas-0123456789abcdef'
process.env.JWT_EXPIRES_IN = '1h'
process.env.FRONTEND_URL = 'http://localhost:3000'
delete process.env.FACE_MATCH_THRESHOLD

function connectionOptions(extra = {}) {
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
    ...extra
  }
}

/** Crea (o recrea) la base de prueba con el esquema y las migraciones del repositorio. */
export async function resetTestDatabase() {
  const schemaSql = fs.readFileSync(path.join(repoDir, 'database/schema.sql'), 'utf8')
    .replace(/CREATE DATABASE IF NOT EXISTS\s+sistema_rrhh\b/i, `CREATE DATABASE IF NOT EXISTS \`${TEST_DB}\``)
    .replace(/USE\s+sistema_rrhh\s*;/i, `USE \`${TEST_DB}\`;`)
  if (!schemaSql.includes(`USE \`${TEST_DB}\``)) {
    throw new Error('No se pudo redirigir schema.sql a la base de prueba; se aborta para no tocar otra base')
  }

  const conn = await mysql.createConnection(connectionOptions())
  try {
    await conn.query(`DROP DATABASE IF EXISTS \`${TEST_DB}\``)
    await conn.query(schemaSql)
    await conn.query(`USE \`${TEST_DB}\``)
    const migrationsDir = path.join(repoDir, 'database/migrations')
    const migrations = fs.existsSync(migrationsDir)
      ? fs.readdirSync(migrationsDir).filter(file => file.endsWith('.sql')).sort()
      : []
    for (const file of migrations) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8')
      const statements = sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '')
      if (/\bUSE\s+/i.test(statements)) throw new Error(`La migración ${file} no debe fijar la base con USE`)
      await conn.query(sql)
    }
  } finally {
    await conn.end()
  }
}

export async function testConnection() {
  return mysql.createConnection(connectionOptions({ database: TEST_DB }))
}
