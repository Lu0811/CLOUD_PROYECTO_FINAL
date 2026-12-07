import { createFogMonitoringRouter } from '../../src/routes/fogMonitoringRoutes.js'
import { FogMonitoring, classifyHeartbeat } from '../../src/fog/monitoring.js'
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SqliteStore } from '../../../fog/src/storage/sqlite-store.js'
import { HttpSyncAdapter } from '../../../fog/src/sync/http-adapter.js'
import { SyncWorker } from '../../../fog/src/sync/worker.js'
import https from 'node:https'
import express from 'express'
import { isolatedPool, assertIsolatedEnvironment } from './support/isolation.js'
import { createNodeAuthenticator, hashNodeToken } from '../../src/fog/node-auth.js'
import { FogIngestionService } from '../../src/fog/ingestion-service.js'
import { MysqlFogRepository } from '../../src/fog/mysql-repository.js'
import { createFogRouter } from '../../src/routes/fogRoutes.js'
import { SimulatedDevice } from '../../../fog/src/adapters/simulated-device.js'
import { toSubmission } from '../../../fog/src/contracts/ingestion.js'

let pool, server, origin, dropNext = false
const token = 'node_test.' + randomBytes(32).toString('base64url')
const actor = { keyId: 'node_test', nodeId: 'fog-arequipa', branchId: 'arequipa', deviceIds: ['sim-arequipa'], tokenHashes: [hashNodeToken(token)] }
const auth = createNodeAuthenticator([actor])
let records
const batch = events => ({ contractVersion: 1, nodeId: actor.nodeId, branchId: actor.branchId, events })
const call = async (body, credential = token) => {
  const response = await fetch(origin + '/api/fog/v1/events/batch', { method: 'POST', headers: {
    Authorization: 'Bearer ' + credential, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}
const count = async () => Number((await pool.query('SELECT COUNT(*) AS total FROM fog_ingested_events'))[0][0].total)

before(async () => {
  pool = await isolatedPool()
  records = (await new SimulatedDevice({ nodeId: actor.nodeId, branchId: actor.branchId, deviceId: actor.deviceIds[0],
    timezone: 'America/Lima', workers: ['worker-demo-001'] }).read({ count: 3 })).map(e => toSubmission({ ...e, localResult: { preliminary: true, processorVersion: 1 } }))
  const app = express()
  app.use((req, res, next) => {
    const json = res.json.bind(res)
    res.json = value => {
      if (dropNext && value.results?.some(result => result.receipt?.acceptance === 'durable')) {
        dropNext = false; req.socket.destroy(); return res
      }
      return json(value)
    }
    next()
  })
  app.use('/api/fog/v1/monitoring', createFogMonitoringRouter({
    authorize: (req, res, next) => {
      // Isolated staff adapter: no production JWT secrets, users or dotenv.
      if (!req.headers.authorization) return res.sendStatus(401)
      if (req.headers.authorization !== 'Bearer isolated-admin') return res.sendStatus(403)
      next()
    }, getMonitoring: () => new FogMonitoring({ pool, registry: [actor] })
  }))
  app.use('/api/fog', createFogRouter({ service: new FogIngestionService({ repository: new MysqlFogRepository({ pool }) }), authenticate: auth, monitoring: new FogMonitoring({ pool, registry: [actor] }) }))
  server = https.createServer({ key: readFileSync(process.env.FOG_TEST_TLS_KEY_FILE), cert: readFileSync(process.env.FOG_TEST_TLS_CERT_FILE) }, app)
  await new Promise(resolve => server.listen(0, '0.0.0.0', resolve))
  origin = 'https://localhost:' + server.address().port
})
beforeEach(async () => { await pool.query('DELETE FROM fog_event_identifiers'); await pool.query('DELETE FROM fog_ingested_events') })
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await pool?.end() })

test('authenticated HTTPS ingestion acknowledges only after independently visible MySQL commit', async () => {
  const r = await call(batch(records))
  assert.equal(r.status, 200)
  assert.ok(r.body.results.every(item => item.status === 'accepted' && item.receipt.acceptance === 'durable'))
  assert.equal(await count(), 3)
  const [rows] = await pool.query('SELECT processing_status, simulated, local_result_json FROM fog_ingested_events')
  assert.ok(rows.every(row => row.processing_status === 'pending' && row.simulated === 1))
})

test('invalid credentials and unauthorized batch or event identities are rejected', async () => {
  assert.equal((await call(batch(records), 'node_test.' + randomBytes(32).toString('base64url'))).status, 401)
  assert.equal((await call({ ...batch(records), nodeId: 'other' })).status, 403)
  assert.equal((await call({ ...batch(records), branchId: 'other' })).status, 403)
  for (const forgedIdentity of [{ deviceId: 'other-device' }, { nodeId: 'other-node' }, { branchId: 'other-branch' }]) {
    const forged = toSubmission({ ...records[0].event, ...forgedIdentity })
    assert.equal((await call(batch([forged]))).body.results[0].code, 'NODE_SCOPE_MISMATCH')
  }
  assert.equal(await count(), 0)
})

test('contract, integrity, batch and request-body limits are enforced', async () => {
  const invalid = { ...records[0], event: { ...records[0].event, contractVersion: 999 } }
  assert.equal((await call(batch([invalid]))).body.results[0].code, 'INVALID_EVENT')
  assert.equal((await call(batch([{ ...records[0], payloadHash: '0'.repeat(64) }]))).body.results[0].code, 'INVALID_EVENT')
  assert.equal((await call(batch(Array.from({ length: 101 }, () => records[0])))).status, 400)
  assert.equal((await call(batch([]))).status, 400)
  assert.equal((await call({ ...batch(records), padding: 'x'.repeat(530000) })).status, 413)
  assert.equal(await count(), 0)
})

test('identical retry, stable source alias and concurrent submissions yield one canonical record', async () => {
  const responses = await Promise.all(Array.from({ length: 8 }, () => call(batch([records[0]]))))
  assert.ok(responses.every(r => ['accepted', 'duplicate'].includes(r.body.results[0].status)))
  assert.equal(await count(), 1)
  const alias = toSubmission({ ...records[0].event, eventId: 'another-download-id' })
  assert.equal((await call(batch([alias]))).body.results[0].status, 'duplicate')
  const conflictingAlias = toSubmission({ ...records[1].event, eventId: 'another-download-id' })
  assert.equal((await call(batch([conflictingAlias]))).body.results[0].code, 'EVENT_CONFLICT')
  assert.equal(await count(), 1)
})

test('conflicting IDs are permanent and a batch can contain accepted, duplicate and rejected results', async () => {
  await call(batch([records[0]]))
  const conflict = toSubmission({ ...records[0].event, payload: { ...records[0].event.payload, changed: true } })
  assert.equal((await call(batch([conflict]))).body.results[0].retryable, false)
  const bad = { ...records[2], event: { ...records[2].event, workerId: '' } }
  const r = await call(batch([records[0], records[1], bad]))
  assert.deepEqual(r.body.results.map(item => item.status), ['duplicate', 'accepted', 'rejected'])
  assert.equal(await count(), 2)
})

test('database failure before commit returns retryable result without a durable receipt or partial insert', async () => {
  await pool.query("CREATE TRIGGER fail_fog_identifier BEFORE INSERT ON fog_event_identifiers FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'injected test failure'")
  try {
    const r = await call(batch([records[0]]))
    assert.equal(r.body.results[0].status, 'retry')
    assert.equal(r.body.results[0].receipt, undefined)
    assert.equal(await count(), 0)
  } finally { await pool.query('DROP TRIGGER fail_fog_identifier') }
})

test('node key rotation accepts current/previous hashes and rejects removed credentials', () => {
  const replacement = 'node_test.' + randomBytes(32).toString('base64url')
  const rotating = createNodeAuthenticator([{ ...actor, tokenHashes: [hashNodeToken(replacement), hashNodeToken(token)] }])
  assert.equal(rotating('Bearer ' + replacement).nodeId, actor.nodeId)
  assert.equal(rotating('Bearer ' + token).nodeId, actor.nodeId)
  assert.equal(createNodeAuthenticator([{ ...actor, tokenHashes: [hashNodeToken(replacement)] }])('Bearer ' + token), null)
})

test('test bootstrap fails closed before connecting when any production-style configuration is supplied', () => {
  assert.throws(() => assertIsolatedEnvironment({ ...process.env, DATABASE_URL: 'mysql://not-permitted.invalid/production' }))
  assert.throws(() => assertIsolatedEnvironment({ ...process.env, FOG_TEST_MYSQL_HOST: 'not-permitted.invalid' }))
  assert.throws(() => assertIsolatedEnvironment({ ...process.env, FOG_TEST_MYSQL_DATABASE: 'sistema_rrhh' }))
})


test('lost HTTPS acknowledgment after real commit retries idempotently with local event retained', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fog-lost-ack-'))
  let now = '2026-12-06T15:00:00.000Z'
  const clock = () => now
  const store = new SqliteStore({ path: join(dir, 'event.sqlite'), nodeId: actor.nodeId, branchId: actor.branchId, clock })
  try {
    store.persistEvent(records[0].event)
    const worker = new SyncWorker({ store, clock, random: () => 0, retry: { baseMs: 100, maxMs: 1000 },
      transport: new HttpSyncAdapter({ endpoint: origin + '/api/fog/v1/events/batch', credentialProvider: () => token }) })
    dropNext = true
    assert.equal((await worker.runOnce()).retried, 1)
    assert.equal(await count(), 1)
    assert.equal(store.getCounters().pending, 1)
    now = '2026-12-06T15:00:01.000Z'
    assert.equal((await worker.runOnce()).accepted, 1)
    assert.equal(await count(), 1)
    assert.equal(store.getCounters().events, 1)
    assert.equal(store.getCounters().pending, 0)
  } finally { dropNext = false; store.close(); rmSync(dir, { recursive: true, force: true }) }
})


test('heartbeat authentication, scope, validation, persistence, replay and freshness', async () => {
  const heartbeat = { contractVersion: 1, nodeId: actor.nodeId, branchId: actor.branchId, deviceIds: actor.deviceIds,
    observedAt: new Date().toISOString(), agentVersion: '0.1.0', lastSuccessfulSync: null,
    metrics: { events: 10, pending: 3, accepted: 7, blocked: 1, rejected: 1 } }
  const post = async (body, credential = token) => {
    const r = await fetch(origin + '/api/fog/v1/heartbeat', { method: 'POST', headers: { Authorization: 'Bearer ' + credential,
      'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.status
  }
  assert.equal(await post(heartbeat, 'invalid'), 401)
  assert.equal(await post({ ...heartbeat, branchId: 'unauthorized' }), 400)
  assert.equal(await post({ ...heartbeat, metrics: { ...heartbeat.metrics, pending: -1 } }), 400)
  assert.equal(await post(heartbeat), 200)
  const monitoring = new FogMonitoring({ pool, registry: [actor] })
  let result = await monitoring.read()
  assert.equal(result.nodes[0].status, 'online')
  assert.equal(result.summary.reported.pending, 3)
  assert.equal(await post({ ...heartbeat, observedAt: '2020-01-01T00:00:00.000Z', metrics: { events: 0, pending: 0, accepted: 0, blocked: 0, rejected: 0 } }), 200)
  result = await monitoring.read()
  assert.equal(result.summary.reported.pending, 3)
  assert.equal(classifyHeartbeat(null, Date.now(), 90000).status, 'unknown')
  assert.equal(classifyHeartbeat({ receivedAt: heartbeat.observedAt }, Date.parse(heartbeat.observedAt) + 90001, 90000).status, 'unreachable')
})

test('monitoring transport enforces staff authorization and never exposes node credentials', async () => {
  const endpoint = origin + '/api/fog/v1/monitoring/nodes'
  assert.equal((await fetch(endpoint)).status, 401)
  assert.equal((await fetch(endpoint, { headers: { Authorization: 'Bearer ' + token } })).status, 403)
  const response = await fetch(endpoint, { headers: { Authorization: 'Bearer isolated-admin' } })
  assert.equal(response.status, 200)
  const data = await response.text()
  assert.ok(!data.includes('tokenHashes'))
  assert.ok(!data.includes(token))
})
