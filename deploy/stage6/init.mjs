// Runs exclusively against the disposable Compose MySQL, never a host .env.
import assert from 'node:assert/strict'
assert.equal(process.env.DB_HOST, 'mysql')
assert.equal(process.env.TEST_DB_NAME, 'stage6_runtime_test')
assert.equal(process.env.DATABASE_URL, undefined)
const { resetTestDatabase, testConnection } = await import('../../backend/test/helpers/testEnv.js')
const { seedBaseData } = await import('../../backend/test/helpers/fixtures.js')
let initialized = false
try {
  const existing = await testConnection()
  try {
    const [tables] = await existing.query("SHOW TABLES LIKE 'stage6_bootstrap'")
    initialized = tables.length > 0
  } finally { await existing.end() }
} catch (error) { if (error.code !== 'ER_BAD_DB_ERROR') throw error }
if (initialized) {
  console.log('Synthetic runtime database already initialized')
  process.exit(0)
}
await resetTestDatabase()
const conn = await testConnection()
try {
  await seedBaseData(conn)
  await conn.query("CREATE USER IF NOT EXISTS 'stage6_app'@'%' IDENTIFIED BY 'stage6-isolated-app-only'")
  await conn.query("GRANT SELECT, INSERT, UPDATE, DELETE ON stage6_runtime_test.* TO 'stage6_app'@'%'")
  await conn.query('CREATE TABLE stage6_bootstrap (id INT PRIMARY KEY)')
  console.log('Synthetic runtime database initialized')
} finally { await conn.end() }
