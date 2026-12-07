import { setImmediate } from 'node:timers/promises'

/** Orchestrates an injected device, processor and store. No transport is instantiated. */
export class FogAgent {
  constructor({ adapter, processor, store, logger = () => {} }) {
    this.adapter = adapter
    this.processor = processor
    this.store = store
    this.logger = logger
  }

  async runOnce(options = {}) {
    const records = await this.adapter.read(options)
    const counts = { received: 0, stored: 0, duplicates: 0, rejected: 0, ambiguous: 0,
      entries: 0, exits: 0, onTime: 0, late: 0 }
    const rejections = {}
    for (const record of records) {
      if (options.signal?.aborted) break
      const result = this.processor.process(record)
      counts.received++
      if (result.status === 'rejected') {
        counts.rejected++
        rejections[result.code] = (rejections[result.code] || 0) + 1
      } else if (result.status === 'duplicate') {
        counts.duplicates++
      } else {
        counts.stored++
        if (result.localResult.direction === 'entry') counts.entries++
        if (result.localResult.direction === 'exit') counts.exits++
        if (result.localResult.direction === 'unknown') counts.ambiguous++
        if (result.localResult.attendance === 'on_time') counts.onTime++
        if (result.localResult.attendance === 'late') counts.late++
      }
      if (counts.received % 25 === 0) await setImmediate()
    }
    const result = { processing: { scope: 'current_batch', ...counts, rejections }, storage: this.store.getCounters(),
      interrupted: Boolean(options.signal?.aborted) }
    this.logger({ event: 'batch_completed', ...result })
    return result
  }

  async close() {
    try { await this.adapter.close() } finally { this.store.close() }
  }
}
