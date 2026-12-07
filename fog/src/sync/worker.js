import { randomUUID } from 'node:crypto'

export class SyncWorker {
  #running = null
  constructor({ store, transport, batchSize = 50, timeoutMs = 10000, retry = {}, clock = () => new Date().toISOString(),
    random = Math.random, logger = () => {} }) {
    if (!Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 100) throw new RangeError('Invalid sync batch size')
    this.store = store; this.transport = transport; this.batchSize = batchSize
    this.leaseMs = timeoutMs + 5000
    this.retry = { baseMs: 1000, maxMs: 60000, maxAttempts: 20, ...retry }
    if (this.retry.unlimitedTransient !== undefined && typeof this.retry.unlimitedTransient !== 'boolean') throw new TypeError('Invalid transient retry policy')
    for (const key of ['baseMs', 'maxMs', 'maxAttempts']) if (!Number.isSafeInteger(this.retry[key]) || this.retry[key] < 1) throw new RangeError('Invalid retry settings')
    if (this.retry.baseMs > this.retry.maxMs) throw new RangeError('Retry base exceeds maximum')
    this.clock = clock; this.random = random; this.logger = logger
  }

  runOnce({ signal } = {}) {
    if (!this.#running) this.#running = this.#run(signal).finally(() => { this.#running = null })
    return this.#running
  }

  async #run(signal) {
    const owner = randomUUID()
    const records = this.store.claimPending({ owner, limit: this.batchSize, leaseMs: this.leaseMs })
    const counters = { claimed: records.length, accepted: 0, retried: 0, blocked: 0, rejected: 0, leaseLost: 0 }
    const retry = (record, code, options = {}) => {
      const id = record.event.eventId
      if (options.blocked || options.retryable === false) {
        const state = options.blocked ? 'blocked' : 'rejected'
        this.store.holdEvent(id, { owner, state, code }); counters[state]++; return
      }
      const attempt = this.store.getDelivery(id).retryCount + 1
      if (!this.retry.unlimitedTransient && attempt >= this.retry.maxAttempts) {
        this.store.holdEvent(id, { owner, state: 'blocked', code: 'RETRY_LIMIT_REACHED', cause: code }); counters.blocked++; return
      }
      const cap = Math.min(this.retry.maxMs, this.retry.baseMs * 2 ** Math.min(attempt - 1, 30))
      const delay = Math.max(options.retryAfterMs || 0, Math.floor(cap * (0.5 + this.random() * 0.5)))
      this.store.recordFailure(id, { owner, error: code, nextRetryAt: new Date(Date.parse(this.clock()) + delay).toISOString() })
      counters.retried++
    }
    const guarded = action => {
      try { action() } catch (error) { if (error.code === 'LEASE_LOST') counters.leaseLost++; else throw error }
    }
    try {
      if (!records.length || signal?.aborted) return counters
      let response
      try { response = await this.transport.sendBatch(records.map(record => record.event), { signal }) }
      catch (error) {
        if (!signal?.aborted) for (const record of records) guarded(() => retry(record, /^[A-Z0-9_]{1,80}$/.test(error.code) ? error.code : 'TRANSPORT_FAILURE', error))
        return counters
      }
      const results = response?.contractVersion === 1 && Array.isArray(response.results) ? response.results : []
      for (const record of records) guarded(() => {
        const id = record.event.eventId
        const matches = results.filter(result => result?.eventId === id)
        if (matches.length !== 1) { retry(record, 'INVALID_RESPONSE'); return }
        const result = matches[0]
        if (['accepted', 'duplicate'].includes(result.status) && result.receipt?.acceptance === 'durable') {
          try { this.store.acknowledge(id, result.receipt, { owner }); counters.accepted++ }
          catch (error) { if (error.code === 'LEASE_LOST') throw error; retry(record, 'INVALID_RECEIPT') }
        } else if (result.status === 'rejected' && result.retryable === false) {
          retry(record, /^[A-Z0-9_]{1,80}$/.test(result.code) ? result.code : 'PERMANENT_REJECTION', { retryable: false, blocked: result.blocked === true })
        } else if (result.status === 'retry' && result.retryable === true) retry(record, 'INGESTION_UNAVAILABLE')
        else retry(record, 'INVALID_RESPONSE')
      })
      return counters
    } finally {
      this.store.releaseClaims(owner)
      this.logger({ event: 'sync_completed', synchronization: counters, storage: this.store.getCounters(), delivery: this.store.getSyncCounters() })
    }
  }
}
