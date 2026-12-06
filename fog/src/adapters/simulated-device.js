import { DeviceAdapter } from './device-adapter.js'
import { EVENT_CONTRACT_VERSION, requiredText, sha256 } from '../contracts/event.js'
import { normalizeTimestamp, shiftWallTime } from '../contracts/timestamp.js'

export const SIMULATION_SCENARIOS = Object.freeze(['valid', 'invalid-timestamp', 'unknown-worker',
  'invalid-worker', 'wrong-node', 'wrong-branch', 'wrong-device', 'ambiguous', 'incomplete'])

/** Deterministic source records. count counts unique records, repeats are additional. */
export class SimulatedDevice extends DeviceAdapter {
  constructor({ workers, startAt = '2026-12-07 08:00:00', lateMinutes = 15, ...identity }) {
    super(identity)
    if (!Array.isArray(workers) || !workers.length || workers.some(id => !/^worker-demo-[a-zA-Z0-9-]+$/.test(id)) ||
        new Set(workers).size !== workers.length) throw new TypeError('Unique synthetic worker-demo-* identifiers required')
    if (!Number.isSafeInteger(lateMinutes) || lateMinutes < 0 || lateMinutes > 120) throw new RangeError('lateMinutes must be between 0 and 120')
    normalizeTimestamp(startAt, this.identity.timezone)
    this.workers = [...workers]
    this.startAt = startAt
    this.lateMinutes = lateMinutes
  }

  async read({ count = 100, startIndex = 0, runId = 'demo-v1', repeatEvery = 0, scenario = 'valid', signal } = {}) {
    if (signal?.aborted) throw new DOMException('Read aborted', 'AbortError')
    if (!Number.isSafeInteger(count) || count < 0 || count > 1000 || !Number.isSafeInteger(startIndex) || startIndex < 0 || startIndex > 100000) {
      throw new RangeError('count must be 0-1000 and startIndex 0-100000')
    }
    if (!Number.isSafeInteger(repeatEvery) || repeatEvery < 0 || !SIMULATION_SCENARIOS.includes(scenario)) throw new TypeError('Invalid simulation options')
    requiredText(runId, 'runId')
    const { nodeId, branchId, deviceId, timezone } = this.identity
    const records = []
    for (let offset = 0; offset < count; offset++) {
      const index = startIndex + offset
      const pair = Math.floor(index / 2)
      const direction = index % 2 ? 'exit' : 'entry'
      const day = Math.floor(pair / this.workers.length)
      const minutes = day * 1440 + (direction === 'exit' ? 480 : (pair % 2) * this.lateMinutes)
      const occurredAt = shiftWallTime(this.startAt, minutes)
      const sourceId = 'sim-' + sha256(JSON.stringify([runId, scenario, index]))
      const event = {
        contractVersion: EVENT_CONTRACT_VERSION,
        eventId: 'evt-' + sha256(JSON.stringify([nodeId, branchId, deviceId, sourceId])),
        nodeId, branchId, deviceId, workerId: this.workers[pair % this.workers.length], sourceId,
        occurredAt, sourceTimezone: timezone, occurredAtUtc: normalizeTimestamp(occurredAt, timezone),
        payload: { simulated: true, direction, sequence: index, runId, scenario }
      }
      if (scenario === 'invalid-timestamp') event.occurredAt = '2026-02-30 08:00:00'
      if (scenario === 'unknown-worker') event.workerId = 'worker-demo-unknown'
      if (scenario === 'invalid-worker') event.workerId = ''
      if (scenario === 'wrong-node') event.nodeId = 'other-node'
      if (scenario === 'wrong-branch') event.branchId = 'other-branch'
      if (scenario === 'wrong-device') event.deviceId = 'other-device'
      if (scenario === 'ambiguous') event.payload.direction = 'unknown'
      if (scenario === 'incomplete') delete event.payload.direction
      records.push(event)
      if (repeatEvery && (offset + 1) % repeatEvery === 0) records.push(structuredClone(event))
    }
    return records
  }
}
