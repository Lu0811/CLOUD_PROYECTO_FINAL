import { toSubmission, MAX_BODY_BYTES } from '../contracts/ingestion.js'

export class SyncTransportError extends Error {
  constructor(code, { retryable = true, blocked = false, retryAfterMs = 0 } = {}) {
    super(code); Object.assign(this, { code, retryable, blocked, retryAfterMs })
  }
}

export class HttpSyncAdapter {
  constructor({ endpoint, credentialProvider, timeoutMs = 10000, fetchImpl = fetch }) {
    const url = new URL(endpoint)
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search) throw new TypeError('A plain HTTPS ingestion endpoint is required')
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 10 || timeoutMs > 300000) throw new RangeError('Invalid synchronization timeout')
    this.endpoint = url.href; this.credentialProvider = credentialProvider; this.timeoutMs = timeoutMs; this.fetch = fetchImpl
  }

  async sendBatch(records, { signal } = {}) {
    const body = JSON.stringify({ contractVersion: 1, nodeId: records[0].nodeId, branchId: records[0].branchId,
      events: records.map(toSubmission) })
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) throw new SyncTransportError('BATCH_TOO_LARGE', { retryable: false, blocked: true })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    const stop = () => controller.abort()
    signal?.addEventListener('abort', stop, { once: true })
    if (signal?.aborted) controller.abort()
    try {
      const credential = await this.credentialProvider()
      if (typeof credential !== 'string' || !credential) throw new SyncTransportError('CREDENTIAL_UNAVAILABLE', { blocked: true, retryable: false })
      const response = await this.fetch(this.endpoint, { method: 'POST', headers: {
        'Content-Type': 'application/json', Authorization: 'Bearer ' + credential
      }, body, signal: controller.signal, redirect: 'error' })
      const retryAfter = response.headers.get('retry-after')
      const parsed = retryAfter === null ? 0 : /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now()
      const retryAfterMs = Number.isFinite(parsed) ? Math.max(0, Math.min(parsed, 86400000)) : 0
      if (!response.ok) {
        const blocked = [401, 403, 404, 413, 426].includes(response.status)
        throw new SyncTransportError('HTTP_' + response.status, {
          retryable: [408, 425, 429].includes(response.status) || response.status >= 500,
          blocked, retryAfterMs
        })
      }
      let text = ''
      const decoder = new TextDecoder()
      if (!response.body) throw new SyncTransportError('INVALID_RESPONSE')
      const reader = response.body.getReader()
      let bytes = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        bytes += value.byteLength
        if (bytes > 1024 * 1024) { await reader.cancel(); throw new SyncTransportError('INVALID_RESPONSE') }
        text += decoder.decode(value, { stream: true })
      }
      text += decoder.decode()
      try { return JSON.parse(text) } catch { throw new SyncTransportError('INVALID_RESPONSE') }
    } catch (error) {
      if (error instanceof SyncTransportError) throw error
      throw new SyncTransportError(controller.signal.aborted ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR')
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop) }
  }
}
