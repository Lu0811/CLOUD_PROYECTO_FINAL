import mysql from 'mysql2/promise'

/** This guard runs BEFORE creating a connection and never imports config/db.js or dotenv. */
export function assertIsolatedEnvironment(env) {
  if (env.FOG_TEST_ISOLATED !== '1' || env.NODE_ENV !== 'test' || env.DATABASE_URL || env.DB_HOST ||
      env.FOG_TEST_MYSQL_HOST !== 'mysql' || env.FOG_TEST_MYSQL_DATABASE !== 'fog_ingestion_test' ||
      env.FOG_TEST_MYSQL_USER !== 'fog_test' || !env.FOG_TEST_MYSQL_PASSWORD ||
      !/^[a-f0-9]{64}$/.test(env.FOG_TEST_MARKER || '')) throw new Error('Isolated MySQL configuration required')
}

export async function isolatedPool(env = process.env) {
  assertIsolatedEnvironment(env)
  const pool = mysql.createPool({ host: 'mysql', port: 3306, user: 'fog_test',
    password: env.FOG_TEST_MYSQL_PASSWORD, database: 'fog_ingestion_test',
    connectionLimit: 12, timezone: 'Z', dateStrings: true, multipleStatements: false })
  try {
    const [rows] = await pool.query('SELECT marker FROM fog_test_guard')
    if (rows.length !== 1 || rows[0].marker !== env.FOG_TEST_MARKER) throw new Error('Test database marker mismatch')
    return pool
  } catch { await pool.end(); throw new Error('Test database isolation verification failed') }
}
