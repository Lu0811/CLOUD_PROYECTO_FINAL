import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { requiredText } from './contracts/event.js'
import { normalizeTimestamp } from './contracts/timestamp.js'
import { loadSyncConfig } from './sync/config.js'
import { validateCatalog } from './processing/catalog.js'

function integer(value, fallback, min, max, key) {
  const number = value === undefined ? fallback : Number(value)
  if (!Number.isSafeInteger(number) || number < min || number > max) throw new TypeError(`Invalid ${key}`)
  return number
}

/** Reads only explicitly named FOG_* keys; no dotenv, AWS or backend configuration. */
export function loadConfig(env = process.env) {
  const nodeId = requiredText(env.FOG_NODE_ID, 'FOG_NODE_ID')
  const branchId = requiredText(env.FOG_BRANCH_ID, 'FOG_BRANCH_ID')
  const deviceId = requiredText(env.FOG_DEVICE_ID, 'FOG_DEVICE_ID')
  const deviceType = env.FOG_DEVICE_TYPE || 'simulated'
  if (!['simulated', 'physical'].includes(deviceType)) throw new TypeError('FOG_DEVICE_TYPE must be simulated or physical')
  const timezone = env.FOG_TIMEZONE || 'America/Lima'
  const startAt = env.FOG_SIM_START_AT || '2026-12-07 08:00:00'
  normalizeTimestamp(startAt, timezone)
  const catalogPath = env.FOG_CATALOG_PATH || new URL('../config/workers.example.json', import.meta.url)
  const catalog = validateCatalog(JSON.parse(readFileSync(catalogPath, 'utf8')))
  const dbPath = resolve(requiredText(env.FOG_DB_PATH, 'FOG_DB_PATH'))
  const runId = requiredText(env.FOG_RUN_ID || 'demo-v1', 'FOG_RUN_ID')
  const admsPort = integer(env.FOG_ADMS_PORT, 8080, 1, 65535, 'FOG_ADMS_PORT')
  return { nodeId, branchId, deviceId, deviceType, timezone, dbPath, startAt, runId, catalog, sync: loadSyncConfig(env),
    admsPort,
    batchSize: integer(env.FOG_BATCH_SIZE, 100, 1, 1000, 'FOG_BATCH_SIZE'),
    pollIntervalMs: integer(env.FOG_POLL_INTERVAL_MS, 30000, 100, 3600000, 'FOG_POLL_INTERVAL_MS') }
}
