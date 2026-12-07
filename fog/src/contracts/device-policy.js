import { EventValidationError, requiredText } from './event.js'
import { normalizeTimestamp } from './timestamp.js'
import { validatePhysicalEvent, validSerial } from './physical.js'

export function normalizeDevicePolicies(entry) {
  if (!Array.isArray(entry.deviceIds) || !entry.deviceIds.length || new Set(entry.deviceIds).size !== entry.deviceIds.length ||
      entry.deviceIds.some(id => typeof id !== 'string' || !id)) throw new TypeError('Invalid authorized device IDs')
  // Legacy registry entries authorize only the existing synthetic profile.
  // Physical devices always require an explicit policy, serial and timezone.
  const policies = entry.devicePolicies ?? entry.deviceIds.map(deviceId => ({ deviceId, origin: 'simulated', timezone: 'America/Lima' }))
  if (!Array.isArray(policies) || policies.length !== entry.deviceIds.length ||
      new Set(policies.map(p => p?.deviceId)).size !== policies.length) throw new TypeError('Invalid device policies')
  return policies.map(p => {
    if (!p || !entry.deviceIds.includes(p.deviceId) || !['physical', 'simulated'].includes(p.origin) ||
        typeof p.timezone !== 'string' || (p.origin === 'physical' && !validSerial(p.serialNumber)) ||
        (p.origin === 'simulated' && p.serialNumber != null)) throw new TypeError('Invalid device policy')
    try { new Intl.DateTimeFormat('en', { timeZone: p.timezone }) } catch { throw new TypeError('Invalid device timezone') }
    return { deviceId: p.deviceId, origin: p.origin, timezone: p.timezone, ...(p.origin === 'physical' ? { serialNumber: p.serialNumber } : {}) }
  })
}

export function authorizeDeviceEvent(event, actor) {
  const policy = actor.devicePolicies?.find(p => p.deviceId === event.deviceId)
  if (event.nodeId !== actor.nodeId || event.branchId !== actor.branchId || !policy) throw new EventValidationError('Unauthorized device scope')
  if (event.sourceTimezone !== policy.timezone || normalizeTimestamp(event.occurredAt, policy.timezone) !== event.occurredAtUtc) {
    throw new EventValidationError('Unauthorized or inconsistent device time')
  }
  if (policy.origin === 'physical') {
    validatePhysicalEvent(event)
    if (event.payload.deviceSn !== policy.serialNumber) throw new EventValidationError('Unauthorized serial number')
  } else if (event.payload.simulated !== true || (event.payload.source !== undefined && event.payload.source !== 'simulated') ||
      event.payload.profile === 'adms-attlog-v1' || Object.hasOwn(event.payload, 'deviceSn') || Object.hasOwn(event.payload, 'rawEmployeeId')) {
    throw new EventValidationError('Unauthorized event origin')
  }
  return policy
}

// Token validation happens at ingress; SQS writers remain a trusted IAM boundary.
// Keep retired device policies for replay. Token rotation must not change origin.
export function createDeviceAuthorizer(entries) {
  if (!Array.isArray(entries) || !entries.length) throw new TypeError('Device registry required')
  const actors = entries.map(entry => ({ nodeId: requiredText(entry.nodeId, 'nodeId'), branchId: requiredText(entry.branchId, 'branchId'), devicePolicies: normalizeDevicePolicies(entry) }))
  const scopes = new Set()
  for (const actor of actors) for (const policy of actor.devicePolicies) {
    const key = JSON.stringify([actor.nodeId, policy.deviceId])
    if (scopes.has(key)) throw new TypeError('Ambiguous authorized device')
    scopes.add(key)
  }
  return event => {
    const actor = actors.find(a => a.nodeId === event.nodeId && a.branchId === event.branchId && a.devicePolicies.some(p => p.deviceId === event.deviceId))
    if (!actor) throw new EventValidationError('Unauthorized node/device')
    return authorizeDeviceEvent(event, actor)
  }
}
