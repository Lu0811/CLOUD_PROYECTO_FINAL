// Read-only by default. Mutation flags require separate, explicit user approval.
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
const require = createRequire(new URL('../../backend/package.json', import.meta.url))
const mysql = require('mysql2/promise')
const tf = new URL('../../infrastructure/terraform', import.meta.url).pathname
const aws = args => JSON.parse(execFileSync('aws', ['--region', 'us-east-1', ...args, '--output', 'json'], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }))
let connection
try {
  const outputs = JSON.parse(execFileSync('terraform', ['-chdir=' + tf, 'output', '-json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
  const state = JSON.parse(execFileSync('terraform', ['-chdir=' + tf, 'show', '-json'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
  const registryArn = state.values.root_module.resources.find(r => r.address === 'aws_secretsmanager_secret.containers_registry[0]')?.values.arn
  if (!registryArn) throw new Error('Registry secret infrastructure unavailable')
  const backend = JSON.parse(aws(['secretsmanager', 'get-secret-value', '--secret-id', outputs.backend_secret_arn.value]).SecretString)
  const url = new URL(backend.DATABASE_URL)
  if (url.hostname !== outputs.rds_address.value || url.pathname !== '/' + outputs.rds_database_name.value || url.searchParams.get('ssl') !== 'true' || decodeURIComponent(url.username) !== 'rrhh_app' || typeof backend.JWT_SECRET !== 'string' || backend.JWT_SECRET.length < 32 || !Array.isArray(backend.FOG_NODE_AUTH) || !backend.FOG_NODE_AUTH.length) throw new Error('Backend runtime fields failed validation')
  const { createNodeAuthenticator } = await import('../../backend/src/fog/node-auth.js')
  createNodeAuthenticator(backend.FOG_NODE_AUTH)
  const registryMetadata = aws(['secretsmanager', 'describe-secret', '--secret-id', registryArn])
  const existingVersion = Object.values(registryMetadata.VersionIdsToStages || {}).some(stages => stages.includes('AWSCURRENT'))
  if (existingVersion) {
    const stored = JSON.parse(aws(['secretsmanager', 'get-secret-value', '--secret-id', registryArn]).SecretString)
    if (typeof stored.FOG_INGESTION_NODE_AUTH_JSON !== 'string' || stored.FOG_INGESTION_NODE_AUTH_JSON !== JSON.stringify(backend.FOG_NODE_AUTH)) throw new Error('Stored registry does not match existing validated Fog configuration')
  }
  console.log(JSON.stringify({ backendConfigurationValid: true, registryAlreadyPopulated: existingVersion, registryStringVerified: existingVersion }))
  if (process.argv.includes('--write-registry')) {
    if (existingVersion) throw new Error('Registry already populated; rotation requires separate review')
    const temporary = mkdtempSync(join(tmpdir(), 'hr-stage63-registry-'))
    try {
      const requestFile = join(temporary, 'request.json')
      writeFileSync(requestFile, JSON.stringify({ SecretId: registryArn, SecretString: JSON.stringify({ FOG_INGESTION_NODE_AUTH_JSON: JSON.stringify(backend.FOG_NODE_AUTH) }) }), { mode: 0o600 })
      execFileSync('aws', ['--region', 'us-east-1', 'secretsmanager', 'put-secret-value', '--cli-input-json', 'file://' + requestFile], { stdio: ['ignore', 'pipe', 'pipe'] })
    } finally { rmSync(temporary, { recursive: true, force: true }) }
    console.log('Registry string populated from existing validated configuration; backend secret unchanged')
  }
  const appConnection = await mysql.createConnection({ host: url.hostname, port: Number(url.port || 3306), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    database: outputs.rds_database_name.value, connectTimeout: 5000, ssl: { ca: readFileSync(new URL('../../backend/config/rds-global-bundle.crt', import.meta.url)), rejectUnauthorized: true, verifyIdentity: true } })
  try {
    const [[appTls]] = await appConnection.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'")
    if (!appTls.Value) throw new Error('Application TLS cipher missing')
    await appConnection.query('SELECT 1')
    const [grants] = await appConnection.query('SHOW GRANTS')
    const databaseDml = grants.some(row => {
      const grant = Object.values(row)[0]
      return grant.includes('`' + outputs.rds_database_name.value + '`.*') && ['SELECT', 'INSERT', 'UPDATE', 'DELETE'].every(action => grant.includes(action))
    })
    if (!databaseDml) throw new Error('Application database DML grants require review')
    console.log(JSON.stringify({ applicationUser: 'rrhh_app', applicationTlsVerified: true, applicationDatabaseDmlVerified: true }))
  } finally { await appConnection.end() }
  const admin = JSON.parse(aws(['secretsmanager', 'get-secret-value', '--secret-id', outputs.rds_master_secret_arn.value]).SecretString)
  connection = await mysql.createConnection({ host: outputs.rds_address.value, port: outputs.rds_port.value, user: admin.username, password: admin.password,
    database: outputs.rds_database_name.value, connectTimeout: 5000, ssl: { ca: readFileSync(new URL('../../backend/config/rds-global-bundle.crt', import.meta.url)), rejectUnauthorized: true, verifyIdentity: true } })
  const [[tls]] = await connection.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'")
  if (!tls.Value) throw new Error('TLS cipher missing')
  const [[table]] = await connection.execute('SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=? AND table_name=?', [outputs.rds_database_name.value, 'login_rate_limits'])
  const sql = readFileSync(new URL('../../database/migrations/014_login_rate_limits.sql', import.meta.url), 'utf8')
  console.log(JSON.stringify({ tlsVerified: true, cipher: tls.Value, migrationAlreadyPresent: Boolean(table.n), migrationSha256: createHash('sha256').update(sql).digest('hex') }))
  if (process.argv.includes('--apply-sql')) {
    const approvedHash = process.argv[process.argv.indexOf('--approved-sql-sha256') + 1]
    if (!process.argv.includes('--approved-sql-sha256') || approvedHash !== createHash('sha256').update(sql).digest('hex')) throw new Error('SQL approval hash mismatch')
    await connection.query(sql)
    console.log('Migration 014 applied idempotently; no existing business tables modified')
  }
} catch (error) {
  // Never print AWS response bodies, connection settings, SQL errors or credentials.
  const diagnostic = String(error.stderr || '')
  const awsCode = /An error occurred \(([^)]+)\)/.exec(diagnostic)?.[1] || null
  console.error(JSON.stringify({ prerequisiteCheckFailed: true, code: error.code || error.name, status: error.status || null, awsCode, inputPipeFailure: diagnostic.includes('Unable to load paramfile'), cliJsonFailure: diagnostic.includes('Invalid JSON') || diagnostic.includes('Error parsing parameter') }))
  process.exitCode = 1
} finally { await connection?.end() }
