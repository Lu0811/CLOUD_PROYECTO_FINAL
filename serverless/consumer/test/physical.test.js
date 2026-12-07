import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classify } from '../src/processing.js'
import { createConsumer } from '../src/handler.js'
import { createDeviceAuthorizer } from '../../../fog/src/contracts/device-policy.js'
import { parseAttlogLine } from '../../../fog/src/contracts/physical.js'
import { toSubmission } from '../../../fog/src/contracts/ingestion.js'
import { SimulatedDevice } from '../../../fog/src/adapters/simulated-device.js'
const identity = { nodeId: 'test', branchId: 'test', deviceId: 'zk', timezone: 'America/Lima' }
const policy = { deviceId: 'zk', origin: 'physical', serialNumber: 'SN-TEST', timezone: identity.timezone }
const authorize = createDeviceAuthorizer([{ ...identity, deviceIds: ['zk'], devicePolicies: [policy] }])
const event = parseAttlogLine('123\t2026-12-07 08:00:00\t0\t1\t0', identity, 'SN-TEST')
test('physical receipt is explicit, independent of HR membership and disabled by default', () => {
  assert.throws(() => classify(event, { policy: authorize(event) }), /DISABLED/)
  const result = classify(event, { policy: authorize(event), physicalEnabled: true })
  assert.equal(result.ruleVersion, 'physical-receipt-v1')
  assert.equal(result.status, 'processed')
  assert.equal(result.scope, 'physical_punch_receipt')
  assert.equal(result.workerResolution, 'pending_review')
  assert.equal(result.attendance, 'not_evaluated')
  assert.equal(result.pairing, 'not_evaluated')
})
test('synthetic-cloud-v1 retains its rule and outcomes', async () => {
  const events = await new SimulatedDevice({ ...identity, workers: ['worker-demo-001'] }).read({ count: 2 })
  assert.deepEqual(events.map(e => classify(e).outcome), ['validated_entry', 'validated_exit'])
  assert.ok(events.every(e => classify(e).ruleVersion === 'synthetic-cloud-v1'))
})
test('consumer queue boundary and per-message failures preserve partial success', async () => {
  const handler = createConsumer({ sourceArn: 'expected', getRepository: async () => ({ accept: async record => {
    const result = classify(record.envelope, { policy: authorize(record.envelope), physicalEnabled: true })
    return { processing: result }
  } }) })
  const message = { eventSourceARN: 'expected', messageId: 'valid', body: JSON.stringify({ ...toSubmission(event), contractVersion: 1, enqueuedAt: '2026-12-07T00:00:00.000Z' }) }
  const response = await handler({ Records: [message, { ...message, messageId: 'wrong-source', eventSourceARN: 'other' }, { ...message, messageId: 'invalid', body: 'invalid' }] })
  assert.deepEqual(response.batchItemFailures, [{ itemIdentifier: 'wrong-source' }, { itemIdentifier: 'invalid' }])
})
