import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { SqliteStore } from '../src/storage/sqlite-store.js'

const NOW = '2026-12-06T15:00:00.000Z'
const LATER = '2026-12-06T15:01:00.000Z'
const identity = { nodeId: 'node-demo-arequipa', branchId: 'branch-demo-arequipa' }
const clock = () => NOW
const event = (i = 0, overrides = {}) => ({
  contractVersion: 1, eventId: `event-demo-${i}`, ...identity,
  deviceId: 'device-demo-a', workerId: 'worker-demo-a', sourceId: `source-demo-${i}`,
  occurredAt: '2026-12-06 09:00:00', sourceTimezone: 'America/Lima',
  occurredAtUtc: '2026-12-06T14:00:00.000Z',
  payload: { sequence: i, simulated: true, details: { method: 'synthetic' } }, ...overrides
})
const receipt = id => ({ contractVersion: 1, eventId: id, nodeId: identity.nodeId,
  acceptance: 'durable', receiptId: `receipt-demo-${id}`, acceptedAt: NOW })

function fixture(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hr-fog-storage-'))
  const path = join(dir, 'events.sqlite')
  const store = new SqliteStore({ path, ...identity, clock, ...options })
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  return { store, path, dir }
}

function inspect(path, action) {
  const db = new DatabaseSync(path)
  try { return action(db) } finally { db.close() }
}

test('initializes versioned schema with verified WAL, FULL durability and foreign keys', t => {
  const { store, path } = fixture(t)
  assert.deepEqual(store.getSettings(), {
    schemaVersion: 2, foreignKeys: true, journalMode: 'wal', synchronous: 2, busyTimeoutMs: 5000
  })
  assert.deepEqual(store.getCounters(), { events: 0, outbox: 0, pending: 0, retrying: 0, accepted: 0, due: 0 })
  assert.equal(statSync(path).mode & 0o777, 0o600)
  for (const suffix of ['-wal', '-shm']) assert.equal(statSync(path + suffix).mode & 0o077, 0)
  assert.equal(store.getEvent('missing'), null)
  assert.equal(store.getOutbox('missing'), null)
  inspect(path, db => {
    assert.equal(db.prepare('PRAGMA foreign_key_list(outbox)').all()[0].table, 'events')
    db.exec('PRAGMA foreign_keys = ON')
    assert.throws(() => db.prepare('INSERT INTO outbox (event_id, next_retry_at, created_at) VALUES (?, ?, ?)').run('missing', NOW, NOW))
  })
})

test('100 unique events, duplicate downloads, close/reopen and 25 acknowledgments preserve all events', t => {
  const { store, path } = fixture(t)
  for (let i = 0; i < 100; i++) assert.equal(store.persistEvent(event(i)).inserted, true)
  for (let i = 0; i < 100; i++) assert.equal(store.persistEvent(event(i)).inserted, false)
  const expected = { events: 100, outbox: 100, pending: 100, retrying: 0, accepted: 0, due: 100 }
  assert.deepEqual(store.getCounters(), expected)
  store.close()
  const reopened = new SqliteStore({ path, ...identity, clock })
  t.after(() => reopened.close())
  assert.deepEqual(reopened.getCounters(), expected)
  assert.equal(reopened.getPending().length, 100)
  for (let i = 0; i < 25; i++) reopened.acknowledge(`event-demo-${i}`, receipt(`event-demo-${i}`))
  assert.deepEqual(reopened.getCounters(), { events: 100, outbox: 100, pending: 75, retrying: 0, accepted: 25, due: 75 })
  assert.equal(reopened.getPending().length, 75)
  assert.ok(reopened.getEvent('event-demo-0'))
  reopened.close()
  const again = new SqliteStore({ path, ...identity, clock })
  t.after(() => again.close())
  assert.equal(again.getCounters().accepted, 25)
  assert.equal(again.getOutbox('event-demo-0').acknowledgment.acceptance, 'durable')
})

test('same event ID with changed payload or immutable metadata produces an explicit conflict', t => {
  const { store } = fixture(t)
  store.persistEvent(event())
  for (const change of [{ payload: { sequence: 42 } }, { workerId: 'worker-demo-b' }, { sourceId: 'other' }]) {
    assert.throws(() => store.persistEvent(event(0, change)), { code: 'EVENT_ID_CONFLICT' })
  }
  assert.equal(store.getCounters().events, 1)
  assert.equal(store.getEvent('event-demo-0').payload.sequence, 0)
})

test('stable device source recognizes another allocated event ID and returns the original ID', t => {
  const { store } = fixture(t)
  store.persistEvent(event())
  const duplicate = store.persistEvent(event(0, { eventId: 'new-download-id' }))
  assert.equal(duplicate.inserted, false)
  assert.equal(duplicate.deduplicatedBy, 'sourceId')
  assert.equal(duplicate.event.eventId, 'event-demo-0')
  assert.equal(store.getEvent('new-download-id'), null)
  assert.throws(() => store.persistEvent(event(0, { eventId: 'conflicting-download', payload: { sequence: 99 } })), { code: 'SOURCE_ID_CONFLICT' })
  // A separate device may use the same source sequence.
  assert.equal(store.persistEvent(event(0, { eventId: 'other-device-event', deviceId: 'device-demo-b' })).inserted, true)
  assert.equal(store.getCounters().outbox, 2)
})

test('canonical hashes ignore object key order, preserve arrays and retain preliminary results separately', t => {
  const { store } = fixture(t)
  const original = event(0, { payload: { b: [true, null, 1], a: 'synthetic' } })
  const localResult = { processorVersion: 1, provisional: true, state: 'unclassified' }
  const saved = store.persistEvent(original, { localResult }).event
  const hash = createHash('sha256').update('{"a":"synthetic","b":[true,null,1]}').digest('hex')
  assert.equal(saved.payloadHash, hash)
  assert.deepEqual(saved.payload, original.payload)
  assert.deepEqual(saved.localResult, localResult)
  assert.equal(saved.occurredAt, original.occurredAt)
  assert.equal(saved.occurredAtUtc, original.occurredAtUtc)
  assert.equal(store.persistEvent(event(0, { payload: { a: 'synthetic', b: [true, null, 1] } }), { localResult: { changed: true } }).inserted, false)
  assert.deepEqual(store.getEvent(saved.eventId).localResult, localResult)
})

test('failed attempts and retry schedules survive reopening; only due records are retrieved', t => {
  const { store, path } = fixture(t)
  store.persistEvent(event())
  assert.equal(store.recordFailure('event-demo-0', { error: 'NETWORK_TIMEOUT', nextRetryAt: LATER }).attemptCount, 1)
  assert.equal(store.getPending().length, 0)
  assert.equal(store.getPending({ now: LATER }).length, 1)
  assert.deepEqual(store.getCounters(), { events: 1, outbox: 1, pending: 1, retrying: 1, accepted: 0, due: 0 })
  store.close()
  const reopened = new SqliteStore({ path, ...identity, clock })
  t.after(() => reopened.close())
  const row = reopened.getOutbox('event-demo-0')
  assert.equal(row.lastError, 'NETWORK_TIMEOUT')
  assert.equal(row.nextRetryAt, LATER)
  assert.equal(row.attemptCount, 1)
  reopened.recordFailure(row.eventId, { error: 'SERVICE_UNAVAILABLE', nextRetryAt: LATER })
  assert.equal(reopened.acknowledge(row.eventId, receipt(row.eventId)).attemptCount, 3)
  assert.equal(reopened.getCounters().accepted, 1)
})

test('durable acceptance is idempotent, retained, and never confused with final processing', t => {
  const { store } = fixture(t)
  store.persistEvent(event())
  const ack = receipt('event-demo-0')
  assert.throws(() => store.acknowledge(ack.eventId, { ...ack, acceptance: 'queued-locally' }))
  assert.throws(() => store.acknowledge(ack.eventId, { ...ack, nodeId: 'other-node' }))
  const first = store.acknowledge(ack.eventId, ack)
  assert.deepEqual(store.acknowledge(ack.eventId, ack), first)
  assert.equal(first.status, 'accepted')
  assert.equal(first.attemptCount, 1)
  assert.equal(first.acknowledgedAt, NOW)
  assert.equal(first.nextRetryAt, null)
  assert.equal(store.getPending().length, 0)
  assert.equal(store.getEvent(ack.eventId).payload.simulated, true)
  assert.throws(() => store.recordFailure(ack.eventId, { error: 'STALE_FAILURE', nextRetryAt: LATER }), { code: 'EVENT_ALREADY_ACCEPTED' })
  assert.equal(store.persistEvent(event()).inserted, false)
  assert.equal(store.getCounters().accepted, 1)
})

test('an actual outbox SQL failure rolls back the event too, then permits a later retry', t => {
  const { store, path } = fixture(t)
  inspect(path, db => db.exec(`CREATE TRIGGER fail_outbox BEFORE INSERT ON outbox
    BEGIN SELECT RAISE(ABORT, 'injected outbox failure'); END;`))
  assert.throws(() => store.persistEvent(event()), /injected outbox failure/)
  assert.equal(store.getEvent('event-demo-0'), null)
  assert.deepEqual(store.getCounters(), { events: 0, outbox: 0, pending: 0, retrying: 0, accepted: 0, due: 0 })
  inspect(path, db => db.exec('DROP TRIGGER fail_outbox'))
  assert.equal(store.persistEvent(event()).inserted, true)
})

test('independent node database files never share events, acknowledgments or configuration', t => {
  const a = fixture(t)
  const b = fixture(t, { nodeId: 'node-demo-lima', branchId: 'branch-demo-lima' })
  a.store.persistEvent(event())
  b.store.persistEvent(event(0, { nodeId: 'node-demo-lima', branchId: 'branch-demo-lima', payload: { simulated: 'other' } }))
  a.store.acknowledge('event-demo-0', receipt('event-demo-0'))
  assert.equal(b.store.getCounters().accepted, 0)
  assert.equal(b.store.getCounters().pending, 1)
  assert.equal(a.store.getEvent('event-demo-0').payload.simulated, true)
  assert.equal(b.store.getEvent('event-demo-0').payload.simulated, 'other')
  assert.throws(() => a.store.persistEvent(event(1, { branchId: 'branch-demo-cusco' })), { code: 'EVENT_SCOPE_CONFLICT' })
  assert.throws(() => new SqliteStore({ path: a.path, nodeId: 'wrong-node', branchId: identity.branchId }), { code: 'STORE_IDENTITY_CONFLICT' })
})

test('invalid versions, timestamps and non-JSON data cannot leave partial events', t => {
  const { store } = fixture(t)
  const cyclic = {}; cyclic.self = cyclic
  const invalid = [
    { contractVersion: 2 }, { workerId: '' }, { occurredAtUtc: '2026-02-30T14:00:00.000Z' },
    { occurredAtUtc: '2026-12-06T09:00:00-05:00' }, { sourceTimezone: 'Invalid/Zone' },
    { payload: { unknown: undefined } }, { payload: { number: Infinity } },
    { payload: { timestamp: new Date() } }, { payload: cyclic }, { payload: null }
  ]
  for (const change of invalid) assert.throws(() => store.persistEvent(event(0, change)), { code: 'INVALID_EVENT' })
  assert.equal(store.getCounters().events, 0)
  assert.throws(() => store.getPending({ limit: 0 }), RangeError)
  assert.throws(() => store.recordFailure('missing', { error: 'TIMEOUT', nextRetryAt: LATER }), { code: 'EVENT_NOT_FOUND' })
  assert.throws(() => store.acknowledge('missing', receipt('missing')), { code: 'EVENT_NOT_FOUND' })
})

test('unknown schema versions are rejected rather than silently downgraded', t => {
  const { store, path } = fixture(t)
  store.close()
  inspect(path, db => db.exec('PRAGMA user_version = 999'))
  assert.throws(() => new SqliteStore({ path, ...identity }), { code: 'UNSUPPORTED_SCHEMA' })
})

test('closing is safe and idempotent; later operations fail clearly', t => {
  const { store } = fixture(t)
  store.close()
  store.close()
  assert.throws(() => store.getEvent('missing'), { code: 'STORE_CLOSED' })
})

test('standalone child process operates with empty environment and restricted built-in module access', t => {
  const dir = mkdtempSync(join(tmpdir(), 'hr-fog-offline-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const storage = new URL('../src/storage/sqlite-store.js', import.meta.url).href
  const code = `
    import { registerHooks } from 'node:module';
    const allowed = new Set(['node:module', 'node:sqlite', 'node:fs', 'node:path', 'node:crypto']);
    registerHooks({ resolve(specifier, context, nextResolve) {
      if (!specifier.startsWith('file:') && !specifier.startsWith('.') && !allowed.has(specifier))
        throw new Error('Unexpected dependency');
      return nextResolve(specifier, context);
    }});
    const { SqliteStore } = await import(${JSON.stringify(storage)});
    const store = new SqliteStore(${JSON.stringify({ path: join(dir, 'offline.sqlite'), ...identity })});
    store.persistEvent(${JSON.stringify(event())});
    if (store.getCounters().pending !== 1) throw new Error('Missing durable event');
    store.close();
  `
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    env: {}, cwd: dir, encoding: 'utf8'
  })
  assert.equal(child.status, 0, child.stderr)
})
