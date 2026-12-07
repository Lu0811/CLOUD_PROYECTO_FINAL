// Future execution ONLY through test/run-local.mjs with its disposable MySQL.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import mysql from 'mysql2/promise'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AdmsDevice } from '../../../fog/src/adapters/adms-device.js'
import { PhysicalReceiver } from '../../../fog/src/processing/physical-receiver.js'
import { SqliteStore } from '../../../fog/src/storage/sqlite-store.js'
import { MysqlFogRepository } from '../../../backend/src/fog/mysql-repository.js'
import { hashNodeToken } from '../../../backend/src/fog/node-auth.js'
import { FogMonitoring } from '../../../backend/src/fog/monitoring.js'
import { createDeviceAuthorizer } from '../../../fog/src/contracts/device-policy.js'
import { parseAttlogLine } from '../../../fog/src/contracts/physical.js'
import { toSubmission, validateSubmission } from '../../../fog/src/contracts/ingestion.js'
import { SimulatedDevice } from '../../../fog/src/adapters/simulated-device.js'
import { createHandler } from '../../ingestion/src/handler.js'
import { createConsumer } from '../src/handler.js'
import { processEvent } from '../src/processing.js'
import { reconcile } from '../src/automation.js'

test('HTTP AdmsDevice to SQLite/outbox, ingestion and MySQL: physical receipt, rollback, duplicates, conflicts and recovery', async () => {
  if (process.env.NODE_ENV !== 'test' || process.env.DATABASE_URL || !process.env.FOG_CONSUMER_TEST_PASSWORD ||
      !/^[a-f0-9]{64}$/.test(process.env.FOG_CONSUMER_TEST_MARKER || '')) throw Error('Isolated runner required')
  const pool = mysql.createPool({ host: '127.0.0.1', port: 33061, user: 'fog_test', password: process.env.FOG_CONSUMER_TEST_PASSWORD,
    database: 'fog_processing_test', connectionLimit: 4, multipleStatements: true, dateStrings: true })
  const directory = mkdtempSync(join(tmpdir(), 'hr-physical-chain-'))
  let adapter, store
  try {
    let ready = false
    for (let i = 0; i < 90; i++) { try { await pool.query('SELECT 1'); ready = true; break } catch { await new Promise(r => setTimeout(r, 1000)) } }
    assert.ok(ready)
    for (const file of ['010_fog_ingestion.sql', '011_fog_monitoring.sql', '012_fog_processing.sql', '013_serverless_monitoring.sql']) {
      await pool.query(readFileSync(new URL('../../../database/migrations/' + file, import.meta.url), 'utf8'))
    }
    const token = 'test.' + 't'.repeat(43)
    const identity = { nodeId: 'fog-test', branchId: 'test', deviceId: 'zk', timezone: 'America/Lima' }
    const actor = { keyId: 'test', nodeId: identity.nodeId, branchId: identity.branchId, deviceIds: ['zk', 'sim'], tokenHashes: [hashNodeToken(token)],
      devicePolicies: [{ deviceId: 'zk', origin: 'physical', serialNumber: 'SN-TEST', timezone: identity.timezone },
        { deviceId: 'sim', origin: 'simulated', timezone: identity.timezone }] }
    const authorizeEvent = createDeviceAuthorizer([actor])
    const physical = (pin, verify = 1) => parseAttlogLine(`${pin}\t2026-12-07 08:00:00\t0\t${verify}\t0`, identity, 'SN-TEST')
    let physicalEnabled = false
    const repo = new MysqlFogRepository({ pool, authorizeEvent, processEvent: (c, id, record) => processEvent(c, id, record, { authorizeEvent, physicalEnabled }) })
    const consumer = createConsumer({ getRepository: async () => repo, sourceArn: 'local-queue' })
    const message = (event, id) => ({ eventSourceARN: 'local-queue', messageId: id,
      body: JSON.stringify({ ...toSubmission(event), contractVersion: 1, enqueuedAt: new Date().toISOString() }) })
    const queued = []
    const ingestion = createHandler({ loadRegistry: async () => [actor], physicalEnabled: () => true,
      publish: async value => { queued.push(value); return { MessageId: 'queue-ack' } } })
    store = new SqliteStore({ path: join(directory, 'events.sqlite'), ...identity })
    const receiver = new PhysicalReceiver({ store, ...identity, devicePolicy: actor.devicePolicies[0] })
    adapter = new AdmsDevice({ ...identity, devicePolicy: actor.devicePolicies[0], host: '127.0.0.1', port: 0,
      allowedIps: ['127.0.0.1'], receiveBatch: events => receiver.receive(events) })
    await adapter.start()
    const upload = await fetch(`http://127.0.0.1:${adapter.server.address().port}/iclock/cdata?SN=SN-TEST&table=ATTLOG`,
      { method: 'POST', body: 'UNKNOWN\t2026-12-07 08:00:00\t0\t1\t0' })
    assert.equal(upload.status, 200)
    assert.equal(await upload.text(), 'OK: 1')
    const [pending] = store.getPending()
    assert.equal(store.getCounters().events, 1)
    assert.equal(store.getCounters().outbox, 1)
    assert.equal(store.getCounters().pending, 1)
    const submission = toSubmission(pending.event)
    const punch = submission.event
    assert.deepEqual(punch, physical('UNKNOWN'))
    const response = await ingestion({ version: '2.0', rawPath: '/api/fog/v1/events/batch', requestContext: { http: { method: 'POST' } },
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ contractVersion: 1, nodeId: actor.nodeId, branchId: actor.branchId, events: [submission] }) })
    const receipt = JSON.parse(response.body).results[0].receipt
    assert.equal(receipt.acceptanceStage, 'queue')
    store.acknowledge(punch.eventId, receipt)
    assert.equal(store.getCounters().accepted, 1)
    assert.equal((await pool.query('SELECT COUNT(*) AS n FROM fog_ingested_events'))[0][0].n, 0)
    const first = { eventSourceARN: 'local-queue', messageId: 'one', body: JSON.stringify(queued[0]) }
    assert.equal((await consumer({ Records: [first] })).batchItemFailures.length, 1)
    assert.equal((await pool.query('SELECT COUNT(*) AS n FROM fog_ingested_events'))[0][0].n, 0)
    physicalEnabled = true
    assert.deepEqual((await consumer({ Records: [first] })).batchItemFailures, [])
    assert.deepEqual((await consumer({ Records: [first] })).batchItemFailures, [])
    const alias = { ...punch, eventId: 'physical-download-alias' }
    assert.deepEqual((await consumer({ Records: [message(alias, 'alias')] })).batchItemFailures, [])
    const [results] = await pool.query('SELECT f.simulated,f.event_json,r.result_json,r.rule_version FROM fog_ingested_events f JOIN fog_processing_results r ON r.event_id=f.event_id')
    assert.equal(results.length, 1)
    assert.equal(results[0].simulated, 0)
    const parse = v => typeof v === 'string' ? JSON.parse(v) : v
    assert.deepEqual(parse(results[0].event_json), punch)
    assert.equal(parse(results[0].result_json).workerResolution, 'pending_review')
    assert.equal(results[0].rule_version, 'physical-receipt-v1')
    assert.equal((await consumer({ Records: [message(physical('UNKNOWN', 2), 'conflict')] })).batchItemFailures.length, 1)
    await pool.query("CREATE TRIGGER inject_failure BEFORE INSERT ON fog_processing_results FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='injected'")
    assert.equal((await consumer({ Records: [message(physical('NEW'), 'failed')] })).batchItemFailures.length, 1)
    assert.equal((await pool.execute('SELECT COUNT(*) AS n FROM fog_ingested_events WHERE event_id=?', [physical('NEW').eventId]))[0][0].n, 0)
    await pool.query('DROP TRIGGER inject_failure')
    const [synthetic] = await new SimulatedDevice({ ...identity, deviceId: 'sim', workers: ['worker-demo-001'] }).read({ count: 1 })
    const inbox = new MysqlFogRepository({ pool, authorizeEvent })
    await inbox.accept(validateSubmission(toSubmission(synthetic)))
    await inbox.accept(validateSubmission(toSubmission(physical('PENDING'))))
    const recovery = await reconcile({ pool, runId: 'physical-recovery', limit: 1, authorizeEvent, physicalEnabled: true })
    assert.equal(recovery.syntheticProcessed, 1)
    assert.equal(recovery.physicalReceived, 1)
    const monitoring = await new FogMonitoring({ pool, registry: [actor] }).read()
    assert.equal(monitoring.summary.cloud.syntheticProcessed, 1)
    assert.equal(monitoring.summary.cloud.physicalReceived, 2)
    assert.equal(monitoring.summary.cloud.physicalPendingReview, 2)
    assert.equal((await reconcile({ pool, runId: 'repeat', limit: 1, authorizeEvent, physicalEnabled: true })).selected, 0)
  } finally {
    await adapter?.close()
    store?.close()
    rmSync(directory, { recursive: true, force: true })
    await pool.end()
  }
})
