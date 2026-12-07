import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SimulatedDevice } from '../src/adapters/simulated-device.js'
import { LocalProcessor } from '../src/processing/local-processor.js'
import { SqliteStore } from '../src/storage/sqlite-store.js'

const config = { nodeId: 'fog-arequipa', branchId: 'arequipa', deviceId: 'sim-arequipa', timezone: 'America/Lima',
  catalog: { catalogVersion: 1, workers: [
    { id: 'worker-demo-001', schedule: { entryTime: '08:00:00', toleranceMinutes: 5 } },
    { id: 'worker-demo-002', schedule: { entryTime: '08:00:00', toleranceMinutes: 5 } }
  ] } }

async function fixture(t, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hr-fog-processor-'))
  const path = join(dir, 'events.sqlite')
  const store = new SqliteStore({ path, ...config })
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  const processor = new LocalProcessor({ ...config, ...overrides, store })
  const adapter = new SimulatedDevice({ ...config, workers: config.catalog.workers.map(w => w.id) })
  return { path, store, processor, events: await adapter.read({ count: 4 }) }
}

test('valid entry, exit, on-time and late results remain preliminary and preserve original events', async t => {
  const { store, processor, events } = await fixture(t)
  const results = events.map(e => processor.process(e))
  assert.deepEqual(results.map(r => r.status), ['stored', 'stored', 'stored', 'stored'])
  assert.deepEqual(results.map(r => r.localResult.attendance), ['on_time', 'not_applicable', 'late', 'not_applicable'])
  assert.equal(results[2].localResult.delayMinutes, 15)
  assert.equal(results[0].localResult.preliminary, true)
  assert.equal(results[1].localResult.pairing, 'not_evaluated')
  const saved = store.getEvent(events[0].eventId)
  assert.equal(saved.occurredAt, '2026-12-07 08:00:00')
  assert.equal(saved.occurredAtUtc, '2026-12-07T13:00:00.000Z')
  assert.deepEqual(saved.payload, events[0].payload)
  assert.equal(store.getCounters().outbox, 4)
})

test('timestamps are normalized locally, mismatches and calendar errors are rejected', async t => {
  const { store, processor, events } = await fixture(t)
  const input = { ...events[0] }; delete input.occurredAtUtc
  assert.equal(processor.process(input).status, 'stored')
  assert.equal(store.getEvent(input.eventId).occurredAtUtc, events[0].occurredAtUtc)
  for (const occurredAt of ['2026-02-30 08:00:00', '2026-12-07 25:00:00', { toString: () => '2026-12-07 08:00:00' }]) {
    assert.equal(processor.process({ ...events[1], occurredAt }).status, 'rejected')
  }
  assert.equal(processor.process({ ...events[1], occurredAtUtc: events[0].occurredAtUtc }).code, 'TIMESTAMP_MISMATCH')
  assert.equal(store.getCounters().events, 1)
})

test('unknown/invalid workers and incorrect node, branch, device or timezone never create outbox entries', async t => {
  const { store, processor, events } = await fixture(t)
  const cases = [
    [{ workerId: 'worker-demo-unknown' }, 'UNKNOWN_WORKER'], [{ workerId: '' }, 'INVALID_WORKER'],
    [{ nodeId: 'other-node' }, 'NODE_ID_MISMATCH'], [{ branchId: 'other-branch' }, 'BRANCH_ID_MISMATCH'],
    [{ deviceId: 'other-device' }, 'DEVICE_ID_MISMATCH'],
    [{ sourceTimezone: 'UTC', occurredAtUtc: '2026-12-07T08:00:00.000Z' }, 'TIMEZONE_MISMATCH']
  ]
  for (const [change, code] of cases) assert.equal(processor.process({ ...events[0], ...change }).code, code)
  assert.equal(processor.process({ ...events[0], workerId: 'worker-demo-unknown' }).classification, 'unknown_worker')
  assert.equal(store.getCounters().outbox, 0)
})

test('duplicate detection keeps first result and conflicting identities are rejected', async t => {
  const { store, processor, events } = await fixture(t)
  assert.equal(processor.process(events[0]).status, 'stored')
  assert.equal(processor.process(events[0]).status, 'duplicate')
  assert.equal(processor.process({ ...events[0], eventId: 'another-download' }).deduplicatedBy, 'sourceId')
  const conflict = { ...events[0], payload: { ...events[0].payload, direction: 'exit' } }
  assert.equal(processor.process(conflict).code, 'EVENT_ID_CONFLICT')
  assert.equal(store.getCounters().pending, 1)
  assert.equal(store.getEvent(events[0].eventId).localResult.direction, 'entry')
})

test('ambiguous/incomplete events are explicitly stored as undetermined; no pairing is invented', async t => {
  const { store, processor, events } = await fixture(t)
  const unknown = { ...events[0], payload: { ...events[0].payload, direction: 'unknown' } }
  const missing = { ...events[1], payload: { ...events[1].payload } }; delete missing.payload.direction
  assert.deepEqual(processor.process(unknown).localResult.reasonCodes, ['DIRECTION_UNKNOWN'])
  assert.deepEqual(processor.process(missing).localResult.reasonCodes, ['MISSING_DIRECTION'])
  assert.equal(store.getEvent(unknown.eventId).localResult.attendance, 'undetermined')
  assert.equal(store.getCounters().pending, 2)
})

test('missing schedule is explicit, and tolerance is catalog configuration rather than a final business rule', async t => {
  const catalog = { catalogVersion: 1, workers: [{ id: 'worker-demo-001' },
    { id: 'worker-demo-002', schedule: { entryTime: '08:00:00', toleranceMinutes: 20 } }] }
  const { processor, events } = await fixture(t, { catalog })
  assert.deepEqual(processor.process(events[0]).localResult.reasonCodes, ['SCHEDULE_UNAVAILABLE'])
  assert.equal(processor.process(events[2]).localResult.attendance, 'on_time')
})

test('a pipeline storage failure rolls back atomically and remains a visible operational error', async t => {
  const { path, store, processor, events } = await fixture(t)
  const db = new DatabaseSync(path)
  try { db.exec("CREATE TRIGGER fail_outbox BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT, 'pipeline failure'); END;") }
  finally { db.close() }
  assert.throws(() => processor.process(events[0]), /pipeline failure/)
  assert.equal(store.getCounters().events, 0)
  assert.equal(store.getCounters().outbox, 0)
})
