import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHandler } from '../src/handler.js'
import { createNodeAuthenticator, hashNodeToken } from '../../../backend/src/fog/node-auth.js'
import { createDeviceAuthorizer } from '../../../fog/src/contracts/device-policy.js'
import { parseAttlogLine } from '../../../fog/src/contracts/physical.js'
import { toSubmission } from '../../../fog/src/contracts/ingestion.js'
import { SimulatedDevice } from '../../../fog/src/adapters/simulated-device.js'

const token = 'physical.' + 'p'.repeat(43)
const identity = { nodeId: 'physical-test', branchId: 'test', deviceId: 'zk-test', timezone: 'America/Sao_Paulo' }
const policy = { deviceId: identity.deviceId, origin: 'physical', serialNumber: 'SN-TEST', timezone: identity.timezone }
const actor = { keyId: 'physical', nodeId: identity.nodeId, branchId: identity.branchId, deviceIds: [identity.deviceId], devicePolicies: [policy], tokenHashes: [hashNodeToken(token)] }
const event = parseAttlogLine('unknown\t2026-12-07 08:00:00\t0\t1\t0', identity, 'SN-TEST')
const request = events => ({ version: '2.0', rawPath: '/api/fog/v1/events/batch', requestContext: { http: { method: 'POST' } },
  headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
  body: JSON.stringify({ contractVersion: 1, nodeId: actor.nodeId, branchId: actor.branchId, events }) })

test('physical ingress is off by default; authorized unknown device users enqueue unchanged when explicitly enabled', async () => {
  const published = []
  const handler = physicalEnabled => createHandler({ loadRegistry: async () => [actor], physicalEnabled: () => physicalEnabled,
    publish: async message => { published.push(message); return { MessageId: 'receipt' } } })
  const wire = toSubmission(event)
  const disabled = JSON.parse((await handler(false)(request([wire]))).body).results[0]
  assert.equal(disabled.code, 'PHYSICAL_INGESTION_DISABLED')
  assert.equal(disabled.blocked, true)
  assert.equal(published.length, 0)
  const accepted = JSON.parse((await handler(true)(request([wire]))).body).results[0]
  assert.equal(accepted.receipt.acceptanceStage, 'queue')
  assert.deepEqual(published[0].event, event)
  assert.equal(published[0].contentHash, wire.contentHash)
})

test('node/device policy rejects origin, serial, timezone, biometrics and worker-reference changes before publishing', async () => {
  const handler = createHandler({ loadRegistry: async () => [actor], physicalEnabled: () => true, publish: async () => { assert.fail('must not publish') } })
  const forged = [
    { ...event, deviceId: 'other' },
    { ...event, sourceTimezone: 'America/Lima' },
    { ...event, workerId: 'worker-demo-001' },
    { ...event, payload: { ...event.payload, simulated: true } },
    { ...event, payload: { ...event.payload, deviceSn: 'OTHER' } },
    { ...event, payload: { ...event.payload, fingerprint: 'forbidden' } }
  ]
  for (const value of forged) {
    const result = JSON.parse((await handler(request([toSubmission(value)]))).body).results[0]
    assert.equal(result.status, 'rejected')
    assert.equal(result.receipt, undefined)
  }
})

test('legacy registry authorizes only synthetic Lima devices and requires explicit policy for physical', async () => {
  const legacy = { ...actor }; delete legacy.devicePolicies
  const authorize = createDeviceAuthorizer([legacy])
  assert.throws(() => authorize(event))
  const [synthetic] = await new SimulatedDevice({ ...identity, timezone: 'America/Lima', workers: ['worker-demo-001'] }).read({ count: 1 })
  assert.equal(authorize(synthetic).origin, 'simulated')
  assert.throws(() => authorize({ ...event, sourceTimezone: 'America/Lima', occurredAtUtc: '2026-12-07T13:00:00.000Z',
    payload: { ...event.payload, simulated: true, source: 'simulated' } }))
  const authenticate = createNodeAuthenticator([actor])
  assert.equal(authenticate('Bearer ' + token).devicePolicies[0].serialNumber, 'SN-TEST')
  assert.equal(authenticate('Bearer invalid'), null)
  assert.throws(() => createNodeAuthenticator([{ ...actor, devicePolicies: [{ ...policy, serialNumber: '' }] }]))
})
