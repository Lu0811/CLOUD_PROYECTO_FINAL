import { createHash } from 'node:crypto'

export const EVENT_CONTRACT_VERSION = 1

export class EventValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'EventValidationError'
    this.code = 'INVALID_EVENT'
  }
}

export function requiredText(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > 256 || value.includes('\0')) {
    throw new EventValidationError(`${field} must be a non-empty string of at most 256 characters`)
  }
  return value
}

// Canonical UTC milliseconds permit chronological comparison in SQLite TEXT indexes.
export function utcTimestamp(value, field) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) {
    throw new EventValidationError(`${field} must be a valid UTC timestamp: YYYY-MM-DDTHH:mm:ss.sssZ`)
  }
  return value
}

// JSON values only: no Date/toJSON conversions, undefined, non-finite numbers or cycles.
// Key order is irrelevant; array order and the original JSON values are preserved.
export function canonicalJson(value, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value)
  if (typeof value !== 'object' || ancestors.has(value) ||
      (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) ||
      Object.getOwnPropertySymbols(value).length) {
    throw new EventValidationError('Only finite, acyclic JSON values are supported')
  }
  ancestors.add(value)
  try {
    if (Array.isArray(value)) return '[' + Array.from(value, entry => canonicalJson(entry, ancestors)).join(',') + ']'
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(value[key], ancestors)).join(',') + '}'
  } finally {
    ancestors.delete(value)
  }
}

export const sha256 = value => createHash('sha256').update(value).digest('hex')

export function normalizeEvent(input) {
  const textFields = ['eventId', 'nodeId', 'branchId', 'deviceId', 'workerId', 'sourceId', 'occurredAt', 'sourceTimezone']
  const fields = ['contractVersion', ...textFields, 'occurredAtUtc', 'payload']
  if (!input || Object.getPrototypeOf(input) !== Object.prototype ||
      Object.keys(input).some(key => !fields.includes(key)) || input.contractVersion !== EVENT_CONTRACT_VERSION) {
    throw new EventValidationError('Expected a supported version 1 event envelope')
  }
  const envelope = { contractVersion: input.contractVersion }
  for (const field of textFields) envelope[field] = requiredText(input[field], field)
  try { new Intl.DateTimeFormat('en', { timeZone: envelope.sourceTimezone }) } catch {
    throw new EventValidationError('sourceTimezone must be a supported timezone')
  }
  envelope.occurredAtUtc = utcTimestamp(input.occurredAtUtc, 'occurredAtUtc')
  if (!input.payload || Array.isArray(input.payload) || typeof input.payload !== 'object') {
    throw new EventValidationError('payload must be a JSON object')
  }
  const payloadJson = canonicalJson(input.payload)
  envelope.payload = JSON.parse(payloadJson)
  // Exclude the allocated eventId so repeated downloads with a new ID can be recognized.
  const { eventId, ...content } = envelope
  return { envelope, payloadJson, payloadHash: sha256(payloadJson), contentHash: sha256(canonicalJson(content)) }
}
