import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reportHeartbeat } from '../src/sync/heartbeat.js'
test('heartbeat failures are contained and persisted counters are reported without secrets', async () => {
  const config = { nodeId: 'test', branchId: 'branch', deviceId: 'device', sync: { endpoint: 'https://ingestion.invalid/api/fog/v1/events/batch', timeoutMs: 50, credentialProvider: () => 'test-secret' } }
  const store = { getCounters: () => ({ events: 10, pending: 2, accepted: 8 }), getSyncCounters: () => ({ blocked: 1, rejected: 0 }), getAcceptanceCounters: () => ({ queueAccepted:8 }), getLastSuccessfulSync: () => null }
  assert.equal(await reportHeartbeat({ config, store, fetchImpl: async () => { throw new Error('offline') } }), false)
  assert.equal(await reportHeartbeat({ config, store, fetchImpl: async (url, options) => {
    assert.equal(url.pathname, '/api/fog/v1/heartbeat')
    const body = JSON.parse(options.body)
    assert.equal(body.metrics.pending, 2)
    assert.equal(body.metrics.accepted, 8)
    assert.equal(body.metrics.queueAccepted, 8)
    assert.equal(body.lastSuccessfulSync, null)
    assert.ok(!options.body.includes('test-secret'))
    return new Response('{}')
  } }), true)
  config.sync.telemetryEndpoint = 'https://telemetry.invalid/api/fog/v1/heartbeat'
  assert.equal(await reportHeartbeat({ config, store, fetchImpl: async url => {
    assert.equal(url.host, 'telemetry.invalid')
    assert.equal(url.pathname, '/api/fog/v1/heartbeat')
    return new Response('{}')
  } }), true)

})
