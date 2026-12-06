import { readFileSync } from 'node:fs'
const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url))).version
export async function reportHeartbeat({ config, store, signal, fetchImpl = fetch }) {
  const controller = new AbortController()
  const stop = () => controller.abort()
  const timer = setTimeout(stop, config.sync.timeoutMs)
  signal?.addEventListener('abort', stop, { once: true })
  try {
    if (signal?.aborted) controller.abort()
    const storage = store.getCounters(), delivery = store.getSyncCounters()
    const url = new URL(config.sync.telemetryEndpoint || config.sync.endpoint)
    if (!config.sync.telemetryEndpoint) url.pathname = url.pathname.replace(/\/events\/batch\/?$/, '/heartbeat')
    if (!url.pathname.endsWith('/heartbeat')) throw new Error('Invalid ingestion path')
    const response = await fetchImpl(url, { method: 'POST', redirect: 'error', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + await config.sync.credentialProvider() },
      body: JSON.stringify({ contractVersion: 1, nodeId: config.nodeId, branchId: config.branchId, deviceIds: [config.deviceId],
        agentVersion: version, lastSuccessfulSync: store.getLastSuccessfulSync(), observedAt: new Date().toISOString(), metrics: { ...store.getAcceptanceCounters?.(), events: storage.events, pending: storage.pending,
          accepted: storage.accepted, blocked: delivery.blocked, rejected: delivery.rejected } }) })
    await response.body?.cancel()
    return response.ok
  } catch { return false }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', stop) }
}
