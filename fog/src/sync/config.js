import { readFileSync } from 'node:fs'
import { SyncTransportError } from './http-adapter.js'

export function loadSyncConfig(env, { physical = false } = {}) {
  if (!['true', 'false', undefined].includes(env.FOG_SYNC_ENABLED)) throw new TypeError('Invalid synchronization toggle')
  if (env.FOG_SYNC_ENABLED !== 'true') return { enabled: false }
  const endpoint = new URL(env.FOG_SYNC_URL)
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new TypeError('HTTPS sync endpoint required')
  if ((!env.FOG_SYNC_TOKEN && !env.FOG_SYNC_TOKEN_FILE) || (env.FOG_SYNC_TOKEN && env.FOG_SYNC_TOKEN_FILE)) throw new TypeError('Exactly one node credential source required')
  const number = (key, fallback, min, max) => {
    const result = env[key] === undefined ? fallback : Number(env[key])
    if (!Number.isSafeInteger(result) || result < min || result > max) throw new TypeError('Invalid sync setting: ' + key)
    return result
  }
  const telemetry = env.FOG_TELEMETRY_URL ? new URL(env.FOG_TELEMETRY_URL) : null
  if (telemetry && (telemetry.protocol !== 'https:' || telemetry.username || telemetry.password || telemetry.search || telemetry.hash)) throw new TypeError('HTTPS telemetry endpoint required')
  const config = { enabled: true, telemetryEndpoint: telemetry?.href, endpoint: endpoint.href,
    heartbeatIntervalMs: number('FOG_HEARTBEAT_INTERVAL_MS', 30000, 1000, 3600000),
    batchSize: number('FOG_SYNC_BATCH_SIZE', 50, 1, 100), pollIntervalMs: number('FOG_SYNC_INTERVAL_MS', 1000, 100, 3600000),
    timeoutMs: number('FOG_SYNC_TIMEOUT_MS', 10000, 10, 300000), retry: {
      unlimitedTransient: physical,
      baseMs: number('FOG_SYNC_RETRY_BASE_MS', 1000, 1, 86400000),
      maxMs: number('FOG_SYNC_RETRY_MAX_MS', 60000, 1, 86400000),
      maxAttempts: number('FOG_SYNC_MAX_ATTEMPTS', 20, 1, 100000)
    }, credentialProvider: () => {
      try { return env.FOG_SYNC_TOKEN_FILE ? readFileSync(env.FOG_SYNC_TOKEN_FILE, 'utf8').trim() : env.FOG_SYNC_TOKEN }
      catch { throw new SyncTransportError('CREDENTIAL_UNAVAILABLE', { blocked: true, retryable: false }) }
    } }
  if (config.retry.baseMs > config.retry.maxMs) throw new TypeError('Invalid retry range')
  return config
}
