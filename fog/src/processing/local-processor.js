import { authorizeDeviceEvent, normalizeDevicePolicies } from '../contracts/device-policy.js'
import { normalizeEvent, EventValidationError } from '../contracts/event.js'
import { normalizeTimestamp } from '../contracts/timestamp.js'
import { validateCatalog } from './catalog.js'

const rejected = (code, classification = 'invalid_event') => ({ status: 'rejected', code, classification })
const seconds = time => time.split(':').map(Number).reduce((sum, value, index) => sum + value * [3600, 60, 1][index], 0)

/** Preliminary classification only. No backend imports, shift pairing or payroll rules. */
export class LocalProcessor {
  constructor({ store, nodeId, branchId, deviceId, timezone, catalog, devicePolicy }) {
    this.store = store
    this.identity = { nodeId, branchId, deviceId, timezone }
    this.policy = devicePolicy || normalizeDevicePolicies({ deviceIds: [deviceId], devicePolicies: [{ deviceId, origin: 'simulated', timezone }] })[0]
    this.catalog = validateCatalog(catalog)
    this.workers = new Map(this.catalog.workers.map(worker => [worker.id, worker]))
  }

  process(input) {
    let event
    try {
      if (!input || typeof input !== 'object') return rejected('INVALID_EVENT')
      if (typeof input.workerId !== 'string' || !input.workerId.trim()) return rejected('INVALID_WORKER', 'invalid_worker')
      const utc = normalizeTimestamp(input.occurredAt, input.sourceTimezone)
      if (input.occurredAtUtc !== undefined && input.occurredAtUtc !== utc) return rejected('TIMESTAMP_MISMATCH')
      event = normalizeEvent({ ...input, occurredAtUtc: utc }).envelope
    } catch (error) {
      if (error instanceof EventValidationError) return rejected(error.code)
      throw error
    }
    const { nodeId, branchId, deviceId, timezone } = this.identity
    if (event.nodeId !== nodeId) return rejected('NODE_ID_MISMATCH')
    if (event.branchId !== branchId) return rejected('BRANCH_ID_MISMATCH')
    if (event.deviceId !== deviceId) return rejected('DEVICE_ID_MISMATCH')
    if (event.sourceTimezone !== timezone) return rejected('TIMEZONE_MISMATCH')
    try { authorizeDeviceEvent(event, { nodeId, branchId, devicePolicies: [this.policy] }) }
    catch { return rejected('DEVICE_POLICY_MISMATCH') }
    const worker = this.workers.get(event.workerId)
    if (!worker) return rejected('UNKNOWN_WORKER', 'unknown_worker')
    const direction = event.payload.direction
    if (direction !== undefined && !['entry', 'exit', 'unknown'].includes(direction)) return rejected('INVALID_DIRECTION')
    const localResult = { processorVersion: 1, preliminary: true, catalogVersion: this.catalog.catalogVersion,
      direction: ['entry', 'exit'].includes(direction) ? direction : 'unknown',
      attendance: 'undetermined', pairing: 'not_evaluated', reasonCodes: [] }
    if (direction === undefined || direction === 'unknown') {
      localResult.reasonCodes.push(direction === undefined ? 'MISSING_DIRECTION' : 'DIRECTION_UNKNOWN')
    } else if (direction === 'exit') {
      localResult.attendance = 'not_applicable'
      localResult.reasonCodes.push('SOURCE_DECLARED_EXIT')
    } else if (!worker.schedule) {
      localResult.reasonCodes.push('SCHEDULE_UNAVAILABLE')
    } else {
      const time = event.occurredAt.replace('T', ' ').slice(11)
      const delay = seconds(time) - seconds(worker.schedule.entryTime)
      localResult.delayMinutes = Math.max(0, delay / 60)
      localResult.toleranceMinutes = worker.schedule.toleranceMinutes
      localResult.attendance = delay > worker.schedule.toleranceMinutes * 60 ? 'late' : 'on_time'
      localResult.reasonCodes.push('SYNTHETIC_DAILY_REFERENCE_ONLY')
    }
    try {
      const result = this.store.persistEvent(event, { localResult })
      return { status: result.inserted ? 'stored' : 'duplicate', eventId: result.event.eventId,
        deduplicatedBy: result.deduplicatedBy, localResult: result.event.localResult }
    } catch (error) {
      if (['EVENT_ID_CONFLICT', 'SOURCE_ID_CONFLICT', 'EVENT_SCOPE_CONFLICT'].includes(error.code)) return rejected(error.code)
      // Storage/I/O failures must abort the batch visibly, never masquerade as rejected input.
      throw error
    }
  }
}
