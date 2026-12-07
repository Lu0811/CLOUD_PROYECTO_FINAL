import { randomUUID } from 'node:crypto'
import { canonicalJson } from '../../../fog/src/contracts/event.js'
const iso = value => value instanceof Date ? value.toISOString() : new Date(String(value).replace(' ', 'T') + 'Z').toISOString()

export class MysqlFogRepository {
  constructor({ pool, clock = () => new Date(), processEvent = null, authorizeEvent = null }) { this.pool = pool; this.clock = clock; this.processEvent = processEvent; this.authorizeEvent = authorizeEvent }

  async accept(record) {
    if (this.authorizeEvent) record = { ...record, authorizedOrigin: this.authorizeEvent(record.envelope).origin }
    const c = await this.pool.getConnection()
    const e = record.envelope
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        await c.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
        await c.beginTransaction()
        try {
          const [aliases] = await c.execute(`SELECT f.* FROM fog_event_identifiers i
            JOIN fog_ingested_events f ON f.event_id = i.canonical_event_id WHERE i.event_id = ? FOR UPDATE`, [e.eventId])
          const [sources] = aliases.length ? [[]] : await c.execute('SELECT * FROM fog_ingested_events WHERE source_key = ? FOR UPDATE', [Buffer.from(record.sourceKey, 'hex')])
          const existing = aliases[0] || sources[0]
          if (existing) {
            if (existing.content_hash !== record.contentHash) {
              await c.rollback(); return { conflict: true }
            }
            if (!aliases.length) await c.execute('INSERT INTO fog_event_identifiers (event_id, canonical_event_id) VALUES (?, ?)', [e.eventId, existing.event_id])
            const processing = this.processEvent ? await this.processEvent(c, existing.event_id, record) : null
            await c.commit()
            return { processing, duplicate: true, eventId: existing.event_id, receiptId: existing.receipt_id, acceptedAt: iso(existing.ingested_at) }
          }
          const receiptId = randomUUID()
          const acceptedAt = this.clock().toISOString()
          await c.execute(`INSERT INTO fog_ingested_events
            (event_id, source_key, node_id, branch_id, device_id, worker_id, source_id, contract_version,
             original_timestamp, occurred_at_utc, event_json, payload_hash, content_hash, local_result_json,
             simulated, receipt_id, ingested_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [e.eventId, Buffer.from(record.sourceKey, 'hex'), e.nodeId, e.branchId, e.deviceId, e.workerId, e.sourceId,
            e.contractVersion, e.occurredAt, e.occurredAtUtc, canonicalJson(e), record.payloadHash, record.contentHash,
            record.resultJson, (record.authorizedOrigin ? record.authorizedOrigin === 'simulated' : e.payload.simulated === true) ? 1 : 0, receiptId, acceptedAt.slice(0, -1).replace('T', ' ')])
          await c.execute('INSERT INTO fog_event_identifiers (event_id, canonical_event_id) VALUES (?, ?)', [e.eventId, e.eventId])
          const processing = this.processEvent ? await this.processEvent(c, e.eventId, record) : null
          await c.commit()
          return { processing, duplicate: false, eventId: e.eventId, receiptId, acceptedAt }
        } catch (error) {
          await c.rollback()
          if (!['ER_DUP_ENTRY', 'ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT'].includes(error.code) || attempt === 4) throw error
        }
      }
    } finally { c.release() }
  }
}
