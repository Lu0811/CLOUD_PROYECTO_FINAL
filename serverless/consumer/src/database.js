import mysql from 'mysql2/promise'
import { readFileSync } from 'node:fs'
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager'
import { MysqlFogRepository } from '../../../backend/src/fog/mysql-repository.js'
import { processEvent } from './processing.js'
import { createDeviceAuthorizer } from '../../../fog/src/contracts/device-policy.js'
const secrets = new SecretsManagerClient({ region: process.env.AWS_REGION, maxAttempts: 2 })
let pool, expires = 0
let authorizer, registryExpires = 0
export async function getDeviceAuthorizer() {
  if (!authorizer || Date.now() >= registryExpires) {
    const response = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.FOG_AUTH_SECRET_ARN }), { abortSignal: AbortSignal.timeout(3000) })
    const next = createDeviceAuthorizer(JSON.parse(response.SecretString).FOG_NODE_AUTH)
    authorizer = next
    registryExpires = Date.now() + 60000
  }
  return authorizer
}
export const physicalProcessingEnabled = () => process.env.FOG_PHYSICAL_PROCESSING_ENABLED === 'true'
export async function getPool() {
  if (!pool || Date.now() > expires) {
    const response = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.FOG_DB_SECRET_ARN }), { abortSignal: AbortSignal.timeout(3000) })
    const secret = JSON.parse(response.SecretString)
    if (secret.host !== process.env.RDS_HOST || secret.database !== process.env.RDS_DATABASE || secret.username !== 'fog_consumer' || typeof secret.password !== 'string' || !secret.password) throw new Error('INVALID_DB_SECRET')
    const next = mysql.createPool({ host: secret.host, user: secret.username, password: secret.password, database: secret.database,
      port: 3306, connectionLimit: 1, waitForConnections: true, connectTimeout: 3000, timezone: 'Z', dateStrings: true,
      ssl: { ca: readFileSync(new URL('../certs/global-bundle.pem', import.meta.url)), rejectUnauthorized: true, verifyIdentity: true } })
    if (pool) await pool.end()
    pool = next; expires = Date.now() + 60000
  }
  return pool
}
export async function getRepository() {
  const pool = await getPool()
  const authorizeEvent = await getDeviceAuthorizer()
  // Bound lock waits; database errors abort transactions and return SQS failures.
  return new MysqlFogRepository({ pool: { getConnection: async () => {
    const c = await pool.getConnection()
    try { await c.query('SET SESSION innodb_lock_wait_timeout=2'); await c.query('SET SESSION max_execution_time=2000'); return c }
    catch (error) { c.release(); throw error }
  } }, authorizeEvent, processEvent: (c, id, record) => processEvent(c, id, record, { authorizeEvent, physicalEnabled: physicalProcessingEnabled() }) })
}
