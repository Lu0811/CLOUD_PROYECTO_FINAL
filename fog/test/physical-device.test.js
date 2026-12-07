import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { AdmsDevice } from '../src/adapters/adms-device.js'
import { SqliteStore } from '../src/storage/sqlite-store.js'
import { PhysicalReceiver } from '../src/processing/physical-receiver.js'
import { parseAttlogLine } from '../src/contracts/physical.js'
import { normalizeEvent } from '../src/contracts/event.js'
import { loadConfig } from '../src/config.js'
import { SyncWorker } from '../src/sync/worker.js'

const identity = { nodeId: 'fog-physical-test', branchId: 'test', deviceId: 'zk-test', timezone: 'America/Sao_Paulo' }
const devicePolicy = { deviceId: identity.deviceId, origin: 'physical', serialNumber: 'SN-TEST', timezone: identity.timezone }
const line = (pin = '9999', time = '08:00:00', verify = '1', status = '0') => `${pin}\t2026-12-07 ${time}\t${status}\t${verify}\t0`
const event = value => parseAttlogLine(value, identity, devicePolicy.serialNumber)

async function fixture(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hr-physical-'))
  const path = join(dir, 'events.sqlite')
  let store = new SqliteStore({ path, ...identity })
  const receiver = new PhysicalReceiver({ store, ...identity, devicePolicy })
  const adapter = new AdmsDevice({ ...identity, devicePolicy, port: 0, host: '127.0.0.1', allowedIps: ['127.0.0.1'],
    receiveBatch: events => receiver.receive(events), ...options })
  t.after(async () => { await adapter.close(); store.close(); rmSync(dir, { recursive: true, force: true }) })
  await adapter.start()
  const origin = `http://127.0.0.1:${adapter.server.address().port}`
  const post = async (body, query = 'SN=SN-TEST&table=ATTLOG') => {
    const response = await fetch(`${origin}/iclock/cdata?${query}`, { method: 'POST', body })
    return { status: response.status, body: await response.text() }
  }
  return { adapter, receiver, path, origin, post, get store() { return store },
    reopen() { store.close(); store = new SqliteStore({ path, ...identity }); receiver.store = store } }
}

test('ACK follows durable commit; unknown PIN, restart and replay preserve exactly one event/outbox', async t => {
  const f = await fixture(t)
  f.adapter.receiveBatch = events => {
    const results = f.receiver.receive(events)
    const visible = new DatabaseSync(f.path, { readOnly: true })
    try { assert.equal(visible.prepare('SELECT count(*) AS n FROM outbox').get().n, 1) } finally { visible.close() }
    return results
  }
  assert.deepEqual(await f.post(line()), { status: 200, body: 'OK: 1' })
  f.reopen()
  assert.deepEqual(await f.post(line()), { status: 200, body: 'OK: 1' })
  assert.equal(f.store.getCounters().events, 1)
  assert.equal(f.store.getCounters().outbox, 1)
  const saved = f.store.getEvent(event(line()).eventId)
  assert.equal(saved.workerId, 'device-user:9999')
  assert.equal(saved.occurredAtUtc, '2026-12-07T11:00:00.000Z')
  assert.equal(saved.localResult.workerResolution, 'pending_review')
  assert.equal(saved.localResult.attendance, 'not_evaluated')
  assert.equal(f.store.getSettings().synchronous, 2)
})

test('lost HTTP ACK after commit safely replays without another source record', async t => {
  const f = await fixture(t)
  let request
  f.adapter.receiveBatch = events => {
    const results = f.receiver.receive(events)
    request.destroy(new Error('intentional lost ACK'))
    return results
  }
  await new Promise(resolve => {
    request = http.request(`${f.origin}/iclock/cdata?SN=SN-TEST&table=ATTLOG`, { method: 'POST' })
    request.on('error', resolve)
    request.end(line())
  })
  f.adapter.receiveBatch = events => f.receiver.receive(events)
  assert.deepEqual(await f.post(line()), { status: 200, body: 'OK: 1' })
  assert.equal(f.store.getCounters().events, 1)
})

test('outbox insertion failure rolls back the entire event batch before ACK', async t => {
  const f = await fixture(t)
  const db = new DatabaseSync(f.path)
  try {
    db.exec("CREATE TRIGGER injected_failure BEFORE INSERT ON outbox WHEN (SELECT count(*) FROM outbox)=1 BEGIN SELECT RAISE(ABORT, 'injected'); END")
    assert.equal((await f.post(line() + '\n' + line('7777'))).status, 503)
    assert.equal(f.store.getCounters().events, 0)
    assert.equal(f.store.getCounters().outbox, 0)
    db.exec('DROP TRIGGER injected_failure')
    assert.equal((await f.post(line() + '\n' + line('7777'))).body, 'OK: 2')
  } finally { db.close() }
})

test('content conflict rolls back earlier new records; status discriminates simultaneous punches', async t => {
  const f = await fixture(t)
  await f.post(line())
  const changed = line('9999', '08:00:00', '2')
  assert.equal(event(line()).sourceId, event(changed).sourceId)
  assert.notEqual(normalizeEvent(event(line())).contentHash, normalizeEvent(event(changed)).contentHash)
  assert.equal((await f.post(line('7777') + '\n' + changed)).status, 409)
  assert.equal(f.store.getCounters().events, 1)
  assert.equal((await f.post(line('9999', '08:00:00', '1', '1'))).status, 200)
  assert.equal(f.store.getCounters().events, 2)
})

test('rejects unauthorized SN/IP, non-ATTLOG, invalid fields, biometrics and oversized batches', async t => {
  const f = await fixture(t, { maxBodyBytes: 512, maxRecords: 2 })
  for (const query of ['table=ATTLOG', 'SN=other&table=ATTLOG', 'SN=SN-TEST', 'SN=SN-TEST&table=USER']) {
    assert.notEqual((await f.post(line(), query)).status, 200)
  }
  for (const value of [line() + '\ninvalid', line().replace('2026-12-07', '2026-02-30'), line().replace('\t1\t0', '\tx\t0'), line() + '\tFP=template', Array(3).fill(line()).join('\n')]) {
    assert.equal((await f.post(value)).status, 400)
  }
  assert.equal((await f.post('x'.repeat(513))).status, 413)
  const response = await fetch(f.origin + '/iclock/cdata?SN=SN-TEST')
  const handshake = await response.text()
  assert.match(handshake, /TransFlag=TransData AttLog\r\n/)
  assert.doesNotMatch(handshake, /Enroll|Photo|Face/)
  assert.equal(f.store.getCounters().events, 0)
  const other = await fixture(t, { allowedIps: ['192.0.2.1'] })
  assert.equal((await other.post(line())).status, 403)
})

test('physical sync requires separate activation; offline retries remain recoverable', async t => {
  const f = await fixture(t)
  const env = { FOG_NODE_ID: identity.nodeId, FOG_BRANCH_ID: identity.branchId, FOG_DEVICE_ID: identity.deviceId,
    FOG_DEVICE_TYPE: 'physical', FOG_DB_PATH: f.path, FOG_TIMEZONE: identity.timezone,
    FOG_ADMS_SERIAL: 'SN-TEST', FOG_ADMS_ALLOWED_IPS: '127.0.0.1' }
  assert.equal(loadConfig(env).sync.enabled, false)
  assert.throws(() => loadConfig({ ...env, FOG_SYNC_ENABLED: 'true' }), /explicit activation/)
  await f.post(line())
  const worker = new SyncWorker({ store: f.store, retry: { maxAttempts: 1, unlimitedTransient: true },
    transport: { sendBatch: async () => { throw Object.assign(new Error(), { code: 'NETWORK_ERROR' }) } } })
  assert.equal((await worker.runOnce()).retried, 1)
  assert.equal(f.store.getDelivery(event(line()).eventId).state, 'active')
  const retryAt = f.store.getOutbox(event(line()).eventId).nextRetryAt
  f.reopen()
  assert.equal(f.store.getOutbox(event(line()).eventId).nextRetryAt, retryAt)
  assert.equal(f.store.getDelivery(event(line()).eventId).state, 'active')
})
