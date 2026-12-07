import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync, openSync, closeSync, chmodSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { canonicalJson, normalizeEvent, requiredText, utcTimestamp } from '../contracts/event.js'

export class StorageConflictError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'StorageConflictError'
    this.code = code
  }
}

const fail = (code, message) => { throw new StorageConflictError(code, message) }

/** One durable database file per node/branch. This module never reads process.env. */
export class SqliteStore {
  #db
  #clock
  #nodeId
  #branchId
  #closed = false

  constructor({ path, nodeId, branchId, clock = () => new Date().toISOString() }) {
    requiredText(nodeId, 'nodeId')
    requiredText(branchId, 'branchId')
    if (typeof path !== 'string' || !path.trim() || path === ':memory:') {
      throw new TypeError('path must identify a local persistent SQLite file')
    }
    if (typeof clock !== 'function') throw new TypeError('clock must be a function')
    const file = resolve(path)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    // SQLite inherits the restricted DB permissions for its WAL/SHM sidecars.
    closeSync(openSync(file, 'a', 0o600))
    chmodSync(file, 0o600)
    this.#nodeId = nodeId
    this.#branchId = branchId
    this.#clock = clock
    this.#db = new DatabaseSync(file, { timeout: 5000 })
    try {
      this.#db.exec('PRAGMA foreign_keys = ON; PRAGMA trusted_schema = OFF; PRAGMA busy_timeout = 5000;')
      const version = this.#db.prepare('PRAGMA user_version').get().user_version
      if (![0, 1, 2].includes(version)) fail('UNSUPPORTED_SCHEMA', 'Unsupported local storage schema version')
      const journal = this.#db.prepare('PRAGMA journal_mode = WAL').get().journal_mode
      this.#db.exec('PRAGMA synchronous = FULL;')
      if (journal !== 'wal' || this.#db.prepare('PRAGMA foreign_keys').get().foreign_keys !== 1) {
        fail('UNSAFE_SETTINGS', 'SQLite durability or foreign key settings unavailable')
      }
      this.#transaction(() => {
        // Recheck under the write lock if another opener initialized the file first.
        if (this.#db.prepare('PRAGMA user_version').get().user_version === 0) {
          this.#db.exec(readFileSync(new URL('./migrations/001_initial.sql', import.meta.url), 'utf8'))
          this.#db.exec('PRAGMA user_version = 1;')
          this.#db.prepare('INSERT INTO store_identity VALUES (1, ?, ?)').run(nodeId, branchId)
        }
        if (this.#db.prepare('PRAGMA user_version').get().user_version === 1) {
          this.#db.exec(readFileSync(new URL('./migrations/002_delivery_control.sql', import.meta.url), 'utf8'))
          this.#db.exec('PRAGMA user_version = 2;')
        }
        const identity = this.#db.prepare('SELECT node_id, branch_id FROM store_identity WHERE singleton = 1').get()
        if (identity?.node_id !== nodeId || identity?.branch_id !== branchId) {
          fail('STORE_IDENTITY_CONFLICT', 'Database belongs to a different node or branch')
        }
      })
    } catch (error) {
      this.#db.close()
      this.#closed = true
      throw error
    }
  }

  #assertOpen() {
    if (this.#closed) fail('STORE_CLOSED', 'Storage is closed')
  }

  #now() { return utcTimestamp(this.#clock(), 'clock') }

  #transaction(action) {
    this.#assertOpen()
    this.#db.exec('BEGIN IMMEDIATE')
    try {
      const result = action()
      this.#db.exec('COMMIT')
      return result
    } catch (error) {
      this.#db.exec('ROLLBACK')
      throw error
    }
  }

  #readEvent(row) {
    if (!row) return null
    return {
      contractVersion: row.contract_version, eventId: row.event_id,
      nodeId: row.node_id, branchId: row.branch_id, deviceId: row.device_id,
      workerId: row.worker_id, sourceId: row.source_id, occurredAt: row.occurred_at,
      sourceTimezone: row.source_timezone, occurredAtUtc: row.occurred_at_utc,
      payload: JSON.parse(row.payload_json), payloadHash: row.payload_hash,
      contentHash: row.content_hash,
      localResult: row.local_result_json === null ? null : JSON.parse(row.local_result_json),
      createdAt: row.created_at
    }
  }

  #readOutbox(row) {
    return {
      eventId: row.event_id, status: row.status, attemptCount: row.attempt_count,
      nextRetryAt: row.next_retry_at, lastError: row.last_error, createdAt: row.created_at,
      acknowledgedAt: row.acknowledged_at,
      acknowledgment: row.acknowledgment_json === null ? null : JSON.parse(row.acknowledgment_json)
    }
  }

  /** localResult is an opaque preliminary result; never part of immutable source identity. */
  persistEvent(input, { localResult = null } = {}) {
    return this.persistBatch([{ event: input, localResult }])[0]
  }

  /** All records, outbox rows and delivery controls commit or roll back together. */
  persistBatch(records) {
    if (!Array.isArray(records) || records.length < 1 || records.length > 1000) throw new RangeError('Invalid durable batch size')
    return this.#transaction(() => records.map(({ event, localResult = null }) => this.#persistEvent(event, localResult)))
  }

  #persistEvent(input, localResult) {
    this.#assertOpen()
    const { envelope: e, payloadJson, payloadHash, contentHash } = normalizeEvent(input)
    if (e.nodeId !== this.#nodeId || e.branchId !== this.#branchId) {
      fail('EVENT_SCOPE_CONFLICT', 'Event does not belong to this store')
    }
    const resultJson = localResult === null ? null : canonicalJson(localResult)
    const now = this.#now()
    const byId = this.#db.prepare('SELECT * FROM events WHERE event_id = ?').get(e.eventId)
    const bySource = this.#db.prepare('SELECT * FROM events WHERE node_id = ? AND device_id = ? AND source_id = ?')
      .get(e.nodeId, e.deviceId, e.sourceId)
    const existing = byId || bySource
    if (existing) {
      if (existing.content_hash !== contentHash) {
        fail(byId ? 'EVENT_ID_CONFLICT' : 'SOURCE_ID_CONFLICT', 'Event identity already exists with different content')
      }
      return { inserted: false, deduplicatedBy: byId ? 'eventId' : 'sourceId', event: this.#readEvent(existing) }
    }
    this.#db.prepare(`INSERT INTO events
      (event_id, contract_version, node_id, branch_id, device_id, worker_id, source_id,
       occurred_at, source_timezone, occurred_at_utc, payload_json, payload_hash, content_hash, local_result_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(e.eventId, e.contractVersion, e.nodeId, e.branchId, e.deviceId, e.workerId, e.sourceId,
        e.occurredAt, e.sourceTimezone, e.occurredAtUtc, payloadJson, payloadHash, contentHash, resultJson, now)
    this.#db.prepare('INSERT INTO outbox (event_id, next_retry_at, created_at) VALUES (?, ?, ?)').run(e.eventId, now, now)
    return { inserted: true, deduplicatedBy: null, event: this.getEvent(e.eventId) }
  }

  getEvent(eventId) {
    this.#assertOpen()
    requiredText(eventId, 'eventId')
    return this.#readEvent(this.#db.prepare('SELECT * FROM events WHERE event_id = ?').get(eventId))
  }

  getOutbox(eventId) {
    this.#assertOpen()
    requiredText(eventId, 'eventId')
    const row = this.#db.prepare('SELECT * FROM outbox WHERE event_id = ?').get(eventId)
    return row ? this.#readOutbox(row) : null
  }

  /** Due, unacknowledged records only. Retrieval does not claim or mutate a batch. */
  getPending({ now = this.#now(), limit = 100 } = {}) {
    this.#assertOpen()
    utcTimestamp(now, 'now')
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new RangeError('limit must be between 1 and 1000')
    return this.#db.prepare(`SELECT e.*, o.status, o.attempt_count, o.next_retry_at,
      o.last_error, o.created_at AS outbox_created_at, o.acknowledged_at, o.acknowledgment_json
      FROM outbox o JOIN events e ON e.event_id = o.event_id
      JOIN outbox_delivery d ON d.event_id = o.event_id
      WHERE o.status IN ('pending', 'retry') AND o.next_retry_at <= ? AND d.state = 'active'
        AND (d.lease_until IS NULL OR d.lease_until <= ?)
      ORDER BY o.next_retry_at, o.created_at, o.event_id LIMIT ?`).all(now, now, limit)
      .map(row => ({ event: this.#readEvent(row), outbox: this.#readOutbox({ ...row, created_at: row.outbox_created_at }) }))
  }

  recordFailure(eventId, { error, nextRetryAt, owner }) {
    this.#assertOpen()
    requiredText(eventId, 'eventId')
    // Caller provides a sanitized category, never an HTTP response body or credentials.
    if (typeof error !== 'string' || !error.trim() || error.length > 500) throw new TypeError('error must be a sanitized message of 1-500 characters')
    utcTimestamp(nextRetryAt, 'nextRetryAt')
    if (nextRetryAt < this.#now()) throw new RangeError('nextRetryAt cannot precede the current clock')
    return this.#transaction(() => {
      const current = this.getOutbox(eventId)
      if (!current) fail('EVENT_NOT_FOUND', 'Event not found')
      if (current.status === 'accepted') fail('EVENT_ALREADY_ACCEPTED', 'Accepted events cannot be retried')
      this.#checkLease(eventId, owner)
      this.#db.prepare(`UPDATE outbox SET status = 'retry', attempt_count = attempt_count + 1,
        next_retry_at = ?, last_error = ? WHERE event_id = ?`).run(nextRetryAt, error, eventId)
      this.#db.prepare("UPDATE outbox_delivery SET retry_count = retry_count + 1, lease_owner = NULL, lease_until = NULL, last_code = ?, updated_at = ? WHERE event_id = ?").run(error, this.#now(), eventId)
      return this.getOutbox(eventId)
    })
  }

  /** Record durable acceptance only; this does not assert final cloud processing. */
  acknowledge(eventId, receipt, { owner } = {}) {
    this.#assertOpen()
    requiredText(eventId, 'eventId')
    if (receipt?.contractVersion !== 1 || receipt.eventId !== eventId || receipt.nodeId !== this.#nodeId || receipt.acceptance !== 'durable') {
      throw new TypeError('Expected a version 1 durable acceptance receipt for this event and node')
    }
    requiredText(receipt.receiptId, 'receiptId')
    utcTimestamp(receipt.acceptedAt, 'acceptedAt')
    const json = canonicalJson(receipt)
    const now = this.#now()
    return this.#transaction(() => {
      const current = this.getOutbox(eventId)
      if (!current) fail('EVENT_NOT_FOUND', 'Event not found')
      if (current.status === 'accepted') return current
      this.#checkLease(eventId, owner)
      this.#db.prepare(`UPDATE outbox SET status = 'accepted', attempt_count = attempt_count + 1,
        next_retry_at = NULL, last_error = NULL, acknowledged_at = ?, acknowledgment_json = ? WHERE event_id = ?`)
        .run(now, json, eventId)
      this.#db.prepare("UPDATE outbox_delivery SET state = 'active', retry_count = 0, lease_owner = NULL, lease_until = NULL, last_code = NULL, updated_at = ? WHERE event_id = ?").run(now, eventId)
      return this.getOutbox(eventId)
    })
  }

  getCounters({ now = this.#now() } = {}) {
    this.#assertOpen()
    utcTimestamp(now, 'now')
    // One SELECT gives counters from the same SQLite read snapshot.
    return { ...this.#db.prepare(`SELECT
      (SELECT COUNT(*) FROM events) AS events, COUNT(*) AS outbox,
      COUNT(CASE WHEN status IN ('pending', 'retry') THEN 1 END) AS pending,
      COUNT(CASE WHEN status = 'retry' THEN 1 END) AS retrying,
      COUNT(CASE WHEN status = 'accepted' THEN 1 END) AS accepted,
      COUNT(CASE WHEN status IN ('pending', 'retry') AND next_retry_at <= ? AND event_id IN
        (SELECT event_id FROM outbox_delivery WHERE state = 'active' AND (lease_until IS NULL OR lease_until <= ?)) THEN 1 END) AS due
      FROM outbox`).get(now, now) }
  }

  getDelivery(eventId) {
    this.#assertOpen()
    const row = this.#db.prepare('SELECT * FROM outbox_delivery WHERE event_id = ?').get(eventId)
    return row ? { state: row.state, retryCount: row.retry_count, leaseOwner: row.lease_owner,
      leaseUntil: row.lease_until, lastCode: row.last_code } : null
  }

  #checkLease(eventId, owner) {
    const delivery = this.getDelivery(eventId)
    if ((owner && delivery?.leaseOwner !== owner) ||
        (delivery?.leaseOwner && (delivery.leaseOwner !== owner || delivery.leaseUntil <= this.#now()))) {
      fail('LEASE_LOST', 'Delivery lease is no longer owned by this worker')
    }
  }

  claimPending({ owner, limit = 50, leaseMs = 15000 }) {
    requiredText(owner, 'owner')
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 100 || leaseMs > 3600000) throw new RangeError('Invalid lease duration')
    return this.#transaction(() => {
      const now = this.#now()
      const records = this.getPending({ now, limit })
      const until = new Date(Date.parse(now) + leaseMs).toISOString()
      const update = this.#db.prepare('UPDATE outbox_delivery SET lease_owner = ?, lease_until = ?, updated_at = ? WHERE event_id = ?')
      for (const record of records) update.run(owner, until, now, record.event.eventId)
      return records
    })
  }

  releaseClaims(owner) {
    this.#assertOpen()
    this.#db.prepare('UPDATE outbox_delivery SET lease_owner = NULL, lease_until = NULL WHERE lease_owner = ?').run(owner)
  }

  holdEvent(eventId, { state, code, cause = code, owner }) {
    if (!['blocked', 'rejected'].includes(state) || !/^[A-Z0-9_]{1,80}$/.test(code) || !/^[A-Z0-9_]{1,80}$/.test(cause)) throw new TypeError('Invalid delivery hold')
    return this.#transaction(() => {
      const current = this.getOutbox(eventId)
      if (!current) fail('EVENT_NOT_FOUND', 'Event not found')
      if (current.status === 'accepted') return current
      this.#checkLease(eventId, owner)
      const now = this.#now()
      this.#db.prepare("UPDATE outbox SET status = 'retry', attempt_count = attempt_count + 1, last_error = ?, next_retry_at = ? WHERE event_id = ?").run(cause, now, eventId)
      this.#db.prepare('UPDATE outbox_delivery SET state = ?, retry_count = retry_count + 1, lease_owner = NULL, lease_until = NULL, last_code = ?, updated_at = ? WHERE event_id = ?')
        .run(state, code, now, eventId)
      return this.getOutbox(eventId)
    })
  }

  resumeEvent(eventId) {
    return this.#transaction(() => {
      const current = this.getOutbox(eventId)
      if (!current) fail('EVENT_NOT_FOUND', 'Event not found')
      this.#checkLease(eventId)
      if (current.status === 'accepted') fail('EVENT_ALREADY_ACCEPTED', 'Accepted event needs no recovery')
      const now = this.#now()
      this.#db.prepare("UPDATE outbox_delivery SET state = 'active', retry_count = 0, last_code = NULL, updated_at = ? WHERE event_id = ?").run(now, eventId)
      this.#db.prepare('UPDATE outbox SET next_retry_at = ? WHERE event_id = ?').run(now, eventId)
    })
  }

  getHeld({ limit = 1000 } = {}) {
    this.#assertOpen()
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new RangeError('Invalid limit')
    return this.#db.prepare("SELECT event_id AS eventId, state, last_code AS code, retry_count AS retryCount FROM outbox_delivery WHERE state IN ('blocked','rejected') ORDER BY updated_at, event_id LIMIT ?").all(limit).map(row => ({ ...row }))
  }

  getAcceptanceCounters() {
    this.#assertOpen()
    return { ...this.#db.prepare("SELECT COUNT(*) AS queueAccepted FROM outbox WHERE status='accepted' AND json_extract(acknowledgment_json,'$.acceptanceStage')='queue'").get() }
  }

  getLastSuccessfulSync() {
    this.#assertOpen()
    return this.#db.prepare("SELECT MAX(acknowledged_at) AS at FROM outbox WHERE status = 'accepted'").get().at
  }

  getSyncCounters() {
    this.#assertOpen()
    return { ...this.#db.prepare(`SELECT
      COUNT(CASE WHEN o.status <> 'accepted' AND d.state = 'active' THEN 1 END) AS active,
      COUNT(CASE WHEN o.status <> 'accepted' AND d.state = 'blocked' THEN 1 END) AS blocked,
      COUNT(CASE WHEN o.status <> 'accepted' AND d.state = 'rejected' THEN 1 END) AS rejected,
      COUNT(CASE WHEN o.status <> 'accepted' AND d.lease_until > ? THEN 1 END) AS leased
      FROM outbox o JOIN outbox_delivery d ON d.event_id = o.event_id`).get(this.#now()) }
  }

  getSettings() {
    this.#assertOpen()
    return {
      schemaVersion: this.#db.prepare('PRAGMA user_version').get().user_version,
      foreignKeys: this.#db.prepare('PRAGMA foreign_keys').get().foreign_keys === 1,
      journalMode: this.#db.prepare('PRAGMA journal_mode').get().journal_mode,
      synchronous: this.#db.prepare('PRAGMA synchronous').get().synchronous,
      busyTimeoutMs: this.#db.prepare('PRAGMA busy_timeout').get().timeout
    }
  }

  close() {
    if (!this.#closed) {
      this.#db.close()
      this.#closed = true
    }
  }
}
