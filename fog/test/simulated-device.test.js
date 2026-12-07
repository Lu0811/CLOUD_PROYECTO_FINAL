import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SimulatedDevice } from '../src/adapters/simulated-device.js'
import { normalizeEvent } from '../src/contracts/event.js'
import { normalizeTimestamp } from '../src/contracts/timestamp.js'

const options = { nodeId: 'fog-arequipa', branchId: 'arequipa', deviceId: 'sim-arequipa',
  timezone: 'America/Lima', workers: ['worker-demo-001', 'worker-demo-002'] }

test('deterministic generation reuses the version 1 contract, directions and stable IDs', async () => {
  const a = new SimulatedDevice(options)
  const first = await a.read({ count: 100 })
  assert.deepEqual(await new SimulatedDevice(options).read({ count: 100 }), first)
  assert.equal(first.length, 100)
  assert.equal(new Set(first.map(e => e.eventId)).size, 100)
  for (const e of first) assert.equal(normalizeEvent(e).envelope.contractVersion, 1)
  assert.deepEqual(first.slice(0, 2).map(e => e.payload.direction), ['entry', 'exit'])
  assert.equal(first[0].occurredAtUtc, '2026-12-07T13:00:00.000Z')
  assert.match(first[0].workerId, /^worker-demo-/)
})

test('count, range, timestamp and run configuration are reproducible', async () => {
  const a = new SimulatedDevice({ ...options, startAt: '2026-12-08 10:00:00' })
  assert.equal((await a.read({ count: 0 })).length, 0)
  const all = await a.read({ count: 10 })
  assert.deepEqual(await a.read({ count: 3, startIndex: 4 }), all.slice(4, 7))
  assert.equal(all[0].occurredAt, '2026-12-08 10:00:00')
  assert.notEqual((await a.read({ count: 1, runId: 'another-run' }))[0].sourceId, all[0].sourceId)
  assert.notEqual((await new SimulatedDevice({ ...options, deviceId: 'sim-other' }).read({ count: 1 }))[0].eventId, all[0].eventId)
  await assert.rejects(a.read({ count: 1001 }), RangeError)
})

test('repeated downloads and repeated source records keep identity without sharing mutable payloads', async () => {
  const records = await new SimulatedDevice(options).read({ count: 10, repeatEvery: 2 })
  assert.equal(records.length, 15)
  assert.equal(new Set(records.map(e => e.sourceId)).size, 10)
  assert.deepEqual(records[1], records[2])
  records[2].payload.sequence = 999
  assert.equal(records[1].payload.sequence, 1)
})

test('invalid scenarios are deliberate, reproducible records rather than discarded generator output', async () => {
  const a = new SimulatedDevice(options)
  assert.equal((await a.read({ count: 1, scenario: 'unknown-worker' }))[0].workerId, 'worker-demo-unknown')
  const [bad] = await a.read({ count: 1, scenario: 'invalid-timestamp' })
  assert.throws(() => normalizeTimestamp(bad.occurredAt, bad.sourceTimezone), { code: 'INVALID_EVENT' })
  const [missing] = await a.read({ count: 1, scenario: 'invalid-worker' })
  assert.throws(() => normalizeEvent(missing), { code: 'INVALID_EVENT' })
  assert.equal((await a.read({ count: 1, scenario: 'ambiguous' }))[0].payload.direction, 'unknown')
  const abort = new AbortController(); abort.abort()
  await assert.rejects(a.read({ signal: abort.signal }), { name: 'AbortError' })
})

test('strict timestamp conversion rejects normalization, unsupported zones and invalid clocks', () => {
  assert.equal(normalizeTimestamp('2026-12-07 23:00:00', 'America/Lima'), '2026-12-08T04:00:00.000Z')
  assert.equal(normalizeTimestamp('2026-12-07 08:00:00', 'UTC'), '2026-12-07T08:00:00.000Z')
  for (const value of ['2026-02-30 08:00:00', '2026-12-07 24:00:00', '2026-13-01 08:00:00']) {
    assert.throws(() => normalizeTimestamp(value, 'America/Lima'), { code: 'INVALID_EVENT' })
  }
  // Additional timezones are supported for physical device integration.
  assert.equal(normalizeTimestamp('2026-12-07 08:00:00', 'America/Sao_Paulo'), '2026-12-07T11:00:00.000Z')
  assert.equal(normalizeTimestamp('2026-12-07 08:00:00', 'Europe/London'), '2026-12-07T08:00:00.000Z')
  assert.throws(() => normalizeTimestamp('2026-12-07 08:00:00', 'Invalid/Zone'), { code: 'INVALID_EVENT' })
})
