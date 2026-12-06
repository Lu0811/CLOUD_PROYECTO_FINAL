import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { execFileSync } from 'node:child_process'
import { toSubmission } from '../src/contracts/ingestion.js'
import { SqliteStore } from '../src/storage/sqlite-store.js'
import { SimulatedDevice } from '../src/adapters/simulated-device.js'
import { SyncWorker } from '../src/sync/worker.js'
import { HttpSyncAdapter, SyncTransportError } from '../src/sync/http-adapter.js'
import { loadSyncConfig } from '../src/sync/config.js'

const identity = { nodeId: 'fog-arequipa', branchId: 'arequipa', deviceId: 'sim-arequipa' }
const initial = '2026-12-06T15:00:00.000Z'
const accepted = record => ({ eventId: record.eventId, status: 'accepted', receipt: { contractVersion: 1,
  nodeId: record.nodeId, eventId: record.eventId, acceptance: 'durable', receiptId: 'receipt-' + record.eventId, acceptedAt: initial } })
async function fixture(t, count = 3) {
  const dir = mkdtempSync(join(tmpdir(), 'hr-fog-sync-'))
  const path = join(dir, 'events.sqlite')
  let now = initial
  const clock = () => now
  const store = new SqliteStore({ path, ...identity, clock })
  const events = await new SimulatedDevice({ ...identity, timezone: 'America/Lima', workers: ['worker-demo-001'] }).read({ count })
  for (const event of events) store.persistEvent(event)
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  const worker = transport => new SyncWorker({ store, transport, clock, random: () => 0, retry: { baseMs: 100, maxMs: 1000, maxAttempts: 3 } })
  return { store, path, dir, events, clock, advance: ms => { now = new Date(Date.parse(now) + ms).toISOString() }, worker }
}

test('per-event durable receipts allow partial acceptance; HTTP success alone does not acknowledge events', async t => {
  const f = await fixture(t)
  const worker = f.worker({ sendBatch: async records => ({ contractVersion: 1, results: [accepted(records[0]),
    { eventId: records[1].eventId, status: 'rejected', code: 'EVENT_CONFLICT', retryable: false }] }) })
  const result = await worker.runOnce()
  assert.equal(result.accepted, 1)
  assert.equal(result.rejected, 1)
  assert.equal(result.retried, 1)
  assert.equal(f.store.getCounters().events, 3)
  assert.equal(f.store.getSyncCounters().rejected, 1)
  assert.equal(f.store.getDelivery(f.events[2].eventId).retryCount, 1)
})

test('persistent retry schedule and delivery state survive restart; resumed valid events accept', async t => {
  const f = await fixture(t, 1)
  await f.worker({ sendBatch: async () => { throw new SyncTransportError('NETWORK_ERROR') } }).runOnce()
  const retryAt = f.store.getOutbox(f.events[0].eventId).nextRetryAt
  assert.equal(retryAt, '2026-12-06T15:00:00.050Z')
  f.store.close()
  const reopened = new SqliteStore({ path: f.path, ...identity, clock: f.clock })
  t.after(() => reopened.close())
  assert.equal(reopened.getDelivery(f.events[0].eventId).retryCount, 1)
  assert.equal(reopened.getPending().length, 0)
  f.advance(100)
  const worker = new SyncWorker({ store: reopened, clock: f.clock,
    transport: { sendBatch: async records => ({ contractVersion: 1, results: records.map(accepted) }) } })
  assert.equal((await worker.runOnce()).accepted, 1)
  assert.equal(reopened.getCounters().pending, 0)
  reopened.close()
})

test('auth errors block, permanent errors reject, retry limits hold, and explicit recovery preserves original events', async t => {
  const f = await fixture(t, 1)
  await f.worker({ sendBatch: async () => { throw new SyncTransportError('HTTP_401', { blocked: true, retryable: false }) } }).runOnce()
  assert.equal(f.store.getPending().length, 0)
  assert.equal(f.store.getSyncCounters().blocked, 1)
  assert.equal(f.store.getHeld()[0].code, 'HTTP_401')
  f.store.resumeEvent(f.events[0].eventId)
  const worker = f.worker({ sendBatch: async () => { throw new SyncTransportError('NETWORK_ERROR') } })
  for (let i = 0; i < 3; i++) { await worker.runOnce(); f.advance(2000) }
  assert.equal(f.store.getHeld()[0].code, 'RETRY_LIMIT_REACHED')
  assert.equal(f.store.getOutbox(f.events[0].eventId).attemptCount, 4)
  assert.ok(f.store.getEvent(f.events[0].eventId))
})

test('overlapping workers share no active claims; expired owners cannot mutate a newer lease', async t => {
  const f = await fixture(t)
  let finish
  const transport = { sendBatch: records => new Promise(resolve => { finish = () => resolve({ contractVersion: 1, results: records.map(accepted) }) }) }
  const a = f.worker(transport)
  const first = a.runOnce()
  assert.equal(a.runOnce(), first)
  const other = new SqliteStore({ path: f.path, ...identity, clock: f.clock })
  try { assert.equal((await new SyncWorker({ store: other, transport, clock: f.clock }).runOnce()).claimed, 0) } finally { other.close() }
  finish()
  assert.equal((await first).accepted, 3)
  const extra = (await new SimulatedDevice({ ...identity, timezone: 'America/Lima', workers: ['worker-demo-001'] }).read({ count: 1, startIndex: 10 }))[0]
  f.store.persistEvent(extra)
  f.store.claimPending({ owner: 'old', leaseMs: 100 })
  f.advance(101)
  f.store.claimPending({ owner: 'new', leaseMs: 100 })
  assert.throws(() => f.store.acknowledge(extra.eventId, accepted(extra).receipt, { owner: 'old' }), { code: 'LEASE_LOST' })
  f.store.acknowledge(extra.eventId, accepted(extra).receipt, { owner: 'new' })
})

test('transport enforces HTTPS, classifies HTTP failures and honors Retry-After', async () => {
  const record = (await new SimulatedDevice({ ...identity, timezone: 'America/Lima', workers: ['worker-demo-001'] }).read({ count: 1 }))[0]
  assert.throws(() => new HttpSyncAdapter({ endpoint: 'http://localhost/events' }), TypeError)
  for (const status of [401, 403, 400, 429, 503]) {
    const adapter = new HttpSyncAdapter({ endpoint: 'https://ingestion.invalid/batch', credentialProvider: () => 'test-only',
      fetchImpl: async () => new Response('', { status, headers: { 'Retry-After': '2' } }) })
    await assert.rejects(adapter.sendBatch([record]), error => error.code === 'HTTP_' + status &&
      error.retryable === ([429, 503].includes(status)) && error.retryAfterMs === 2000)
  }
  const adapter = new HttpSyncAdapter({ endpoint: 'https://ingestion.invalid/batch', credentialProvider: () => 'test-only', timeoutMs: 10,
    fetchImpl: (url, options) => new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('aborted')))) })
  await assert.rejects(adapter.sendBatch([record]), { code: 'REQUEST_TIMEOUT' })
  adapter.fetch = async () => { throw new Error('connection refused') }
  await assert.rejects(adapter.sendBatch([record]), { code: 'NETWORK_ERROR' })
})

test('retry-after scheduling is persisted and malformed or non-durable responses never acknowledge', async t => {
  const f = await fixture(t, 1)
  await f.worker({ sendBatch: async () => { throw new SyncTransportError('HTTP_429', { retryAfterMs: 5000 }) } }).runOnce()
  assert.equal(f.store.getOutbox(f.events[0].eventId).nextRetryAt, '2026-12-06T15:00:05.000Z')
  f.advance(6000)
  const malformed = f.worker({ sendBatch: async records => ({ contractVersion: 1, results: [
    { ...accepted(records[0]), receipt: { ...accepted(records[0]).receipt, acceptance: 'not-durable' } }] }) })
  assert.equal((await malformed.runOnce()).accepted, 0)
  assert.equal(f.store.getCounters().accepted, 0)
})

test('schema v1 data upgrades without changing payload, acceptance, or pending state', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'hr-fog-upgrade-'))
  const path = join(dir, 'old.sqlite')
  const db = new DatabaseSync(path)
  db.exec(readFileSync(new URL('../src/storage/migrations/001_initial.sql', import.meta.url), 'utf8'))
  db.exec('PRAGMA user_version=1')
  db.prepare('INSERT INTO store_identity VALUES (1, ?, ?)').run(identity.nodeId, identity.branchId)
  const oldEvents = await new SimulatedDevice({ ...identity, timezone: 'America/Lima', workers: ['worker-demo-001'] }).read({ count: 2 })
  for (const e of oldEvents) {
    const wire = toSubmission(e)
    db.prepare(`INSERT INTO events (event_id, contract_version, node_id, branch_id, device_id, worker_id, source_id,
      occurred_at, source_timezone, occurred_at_utc, payload_json, payload_hash, content_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(e.eventId, 1, e.nodeId, e.branchId, e.deviceId,
        e.workerId, e.sourceId, e.occurredAt, e.sourceTimezone, e.occurredAtUtc, JSON.stringify(e.payload), wire.payloadHash, wire.contentHash, initial)
    db.prepare('INSERT INTO outbox (event_id,next_retry_at,created_at) VALUES (?,?,?)').run(e.eventId, initial, initial)
  }
  db.prepare("UPDATE outbox SET status='accepted',next_retry_at=NULL,acknowledged_at=?,acknowledgment_json=? WHERE event_id=?")
    .run(initial, JSON.stringify(accepted(oldEvents[0]).receipt), oldEvents[0].eventId)
  db.close()
  const store = new SqliteStore({ path, ...identity })
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  assert.equal(store.getSettings().schemaVersion, 2)
  assert.deepEqual(store.getSyncCounters(), { active: 1, blocked: 0, rejected: 0, leased: 0 })
  assert.equal(store.getCounters().events, 2)
  assert.equal(store.getOutbox(oldEvents[0].eventId).status, 'accepted')
  assert.deepEqual(store.getEvent(oldEvents[1].eventId).payload, oldEvents[1].payload)
  assert.equal(store.getCounters().pending, 1)
})

test('sync configuration is disabled by default, configurable, and rejects insecure endpoints', async t => {
  assert.deepEqual(loadSyncConfig({}), { enabled: false })
  assert.throws(() => loadSyncConfig({ FOG_SYNC_ENABLED: 'true', FOG_SYNC_URL: 'http://localhost/test', FOG_SYNC_TOKEN: 'placeholder' }))
  const config = loadSyncConfig({ FOG_SYNC_ENABLED: 'true', FOG_SYNC_URL: 'https://ingestion.invalid/test', FOG_SYNC_TOKEN: 'placeholder' })
  assert.equal(config.endpoint, 'https://ingestion.invalid/test')
  assert.equal(config.credentialProvider(), 'placeholder')
  const f = await fixture(t, 0)
  const output = execFileSync(process.execPath, [new URL('../src/cli.js', import.meta.url).pathname, 'sync', 'once'], {
    encoding: 'utf8', env: { PATH: process.env.PATH, FOG_NODE_ID: identity.nodeId, FOG_BRANCH_ID: identity.branchId,
      FOG_DEVICE_ID: identity.deviceId, FOG_DB_PATH: f.path, FOG_SYNC_ENABLED: 'true',
      FOG_SYNC_URL: config.endpoint, FOG_SYNC_TOKEN: 'placeholder' }, stdio: ['ignore', 'pipe', 'pipe']
  })
  assert.equal(JSON.parse(output.trim()).synchronization.claimed, 0)
})
