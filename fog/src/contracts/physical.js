import { EventValidationError, normalizeEvent, sha256 } from './event.js'
import { normalizeTimestamp } from './timestamp.js'

export const PHYSICAL_PROFILE = 'adms-attlog-v1'
export const validPin = value => typeof value === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(value)
export const validSerial = value => typeof value === 'string' && /^[A-Za-z0-9_.-]{1,80}$/.test(value)
const invalid = () => { throw new EventValidationError('Invalid physical attendance record') }

// ATTLOG has no record ID in the supported wire profile. Status and work code
// discriminate simultaneous punches; verification/reserved metadata is content,
// so changing it for the same source is a conflict, not another punch.
export function physicalSourceId({ deviceSn, rawEmployeeId, deviceStatus, workCode }, occurredAt) {
  return 'adms-' + sha256(JSON.stringify([PHYSICAL_PROFILE, deviceSn, rawEmployeeId, occurredAt, deviceStatus, workCode]))
}

export function validatePhysicalEvent(event) {
  const p = event.payload
  const keys = ['profile', 'source', 'simulated', 'direction', 'deviceSn', 'rawEmployeeId', 'deviceStatus', 'verifyType', 'workCode', 'reserved']
  if (!p || Object.keys(p).some(key => !keys.includes(key)) || p.profile !== PHYSICAL_PROFILE ||
      p.source !== 'physical' || p.simulated !== false || p.direction !== 'unknown' ||
      !validSerial(p.deviceSn) || !validPin(p.rawEmployeeId) || event.workerId !== `device-user:${p.rawEmployeeId}` ||
      ![p.deviceStatus, p.verifyType, p.workCode].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 65535) ||
      !Array.isArray(p.reserved) || p.reserved.length > 2 || p.reserved.some(n => !Number.isSafeInteger(n) || n < 0 || n > 65535) ||
      !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(event.occurredAt) ||
      event.occurredAtUtc !== normalizeTimestamp(event.occurredAt, event.sourceTimezone) ||
      event.sourceId !== physicalSourceId(p, event.occurredAt)) invalid()
  normalizeEvent(event)
  return event
}

export function parseAttlogLine(line, { nodeId, branchId, deviceId, timezone }, serialNumber) {
  if (Buffer.byteLength(line) > 1024) invalid()
  const parts = line.replace(/\r$/, '').split('\t')
  if (parts.length < 5 || parts.length > 7 || !validPin(parts[0]) || parts.slice(2).some(v => !/^\d{1,5}$/.test(v))) invalid()
  const [rawEmployeeId, occurredAt, status, verify, work, ...reserved] = parts
  const payload = { profile: PHYSICAL_PROFILE, source: 'physical', simulated: false, direction: 'unknown',
    deviceSn: serialNumber, rawEmployeeId, deviceStatus: Number(status), verifyType: Number(verify),
    workCode: Number(work), reserved: reserved.map(Number) }
  const sourceId = physicalSourceId(payload, occurredAt)
  const event = { contractVersion: 1, eventId: 'evt-' + sha256(JSON.stringify([nodeId, branchId, deviceId, sourceId])),
    nodeId, branchId, deviceId, workerId: `device-user:${rawEmployeeId}`, sourceId,
    occurredAt, sourceTimezone: timezone, occurredAtUtc: normalizeTimestamp(occurredAt, timezone), payload }
  return validatePhysicalEvent(event)
}
