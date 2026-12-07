import mysql from 'mysql2/promise'
import { resetTestDatabase } from './helpers/testEnv.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHandler } from '../../serverless/ingestion/src/handler.js'
import { createConsumer } from '../../serverless/consumer/src/handler.js'
import { processEvent } from '../../serverless/consumer/src/processing.js'
import { MysqlFogRepository } from '../src/fog/mysql-repository.js'
import { SimulatedDevice } from '../../fog/src/adapters/simulated-device.js'
import { toSubmission } from '../../fog/src/contracts/ingestion.js'
import { hashNodeToken } from '../src/fog/node-auth.js'

test('container contracts preserve Fog queue acceptance and consumer idempotency with real isolated MySQL', async () => {
  await resetTestDatabase()
  const pool = mysql.createPool({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true })
  try {
    const credential = 'synthetic.' + 'a'.repeat(43)
    const registry = [{ keyId: 'synthetic', nodeId: 'stage6', branchId: 'test', deviceIds: ['sim-stage6'], tokenHashes: [hashNodeToken(credential)] }]
    const submissions = (await new SimulatedDevice({ nodeId: 'stage6', branchId: 'test', deviceId: 'sim-stage6', timezone: 'America/Lima', workers: ['worker-demo-001'] }).read({ count: 2 })).map(toSubmission)
    const messages = []
    const ingestion = createHandler({ loadRegistry: async () => registry, publish: async body => {
      const messageId = String(messages.length)
      messages.push({ messageId, body: JSON.stringify(body) })
      return { MessageId: messageId }
    } })
    const response = await ingestion({ version: '2.0', rawPath: '/api/fog/v1/events/batch', requestContext: { http: { method: 'POST' } },
      headers: { authorization: `Bearer ${credential}`, 'content-type': 'application/json' },
      body: JSON.stringify({ contractVersion: 1, nodeId: 'stage6', branchId: 'test', events: submissions }) })
    assert.equal(response.statusCode, 200)
    for (const result of JSON.parse(response.body).results) assert.equal(result.receipt.acceptanceStage, 'queue')
    const consumer = createConsumer({ getRepository: async () => new MysqlFogRepository({ pool, processEvent }) })
    assert.deepEqual(await consumer({ Records: messages }), { batchItemFailures: [] })
    assert.deepEqual(await consumer({ Records: messages }), { batchItemFailures: [] })
    const [[counts]] = await pool.query("SELECT COUNT(*) AS n FROM fog_processing_results WHERE outcome='processed'")
    assert.equal(counts.n, 2)
    const invalid = { messageId: 'invalid', body: '{' }
    assert.deepEqual(await consumer({ Records: [invalid] }), { batchItemFailures: [{ itemIdentifier: 'invalid' }] })
  } finally { await pool.end() }
})
