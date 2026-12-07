import { canonicalJson, normalizeEvent, sha256, EventValidationError } from './event.js'

export const INGESTION_VERSION = 1
export const MAX_BATCH_SIZE = 100
export const MAX_BODY_BYTES = 512 * 1024
const eventFields = ['contractVersion', 'eventId', 'nodeId', 'branchId', 'deviceId', 'workerId',
  'sourceId', 'occurredAt', 'sourceTimezone', 'occurredAtUtc', 'payload']

export function toSubmission(stored) {
  const event = Object.fromEntries(eventFields.map(key => [key, stored[key]]))
  const normalized = normalizeEvent(event)
  return { event: normalized.envelope, payloadHash: normalized.payloadHash,
    contentHash: normalized.contentHash, localResult: stored.localResult ?? null }
}

export function validateSubmission(item) {
  const normalized = normalizeEvent(item?.event)
  if (item.payloadHash !== normalized.payloadHash || item.contentHash !== normalized.contentHash) {
    throw new EventValidationError('Event integrity mismatch')
  }
  const localResult = item.localResult ?? null
  if (localResult !== null && (typeof localResult !== 'object' || Array.isArray(localResult) || localResult.preliminary !== true)) {
    throw new EventValidationError('Local result must remain preliminary')
  }
  const resultJson = localResult === null ? null : canonicalJson(localResult)
  return { ...normalized, resultJson,
    sourceKey: sha256(canonicalJson([normalized.envelope.nodeId, normalized.envelope.deviceId, normalized.envelope.sourceId])) }
}
