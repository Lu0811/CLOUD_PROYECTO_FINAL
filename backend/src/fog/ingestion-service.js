import { authorizeDeviceEvent, normalizeDevicePolicies } from '../../../fog/src/contracts/device-policy.js'
import { INGESTION_VERSION, MAX_BATCH_SIZE, validateSubmission } from '../../../fog/src/contracts/ingestion.js'

export class IngestionError extends Error {
  constructor(status, code, retryable = false) { super(code); Object.assign(this, { status, code, retryable }) }
}

/** Transport/database-neutral core. Repository.accept resolves only after COMMIT. */
export class FogIngestionService {
  constructor({ repository, physicalEnabled = false }) { this.repository = repository; this.physicalEnabled = physicalEnabled }

  async ingestBatch(batch, actor) {
    if (batch?.contractVersion !== INGESTION_VERSION || !Array.isArray(batch.events) ||
        batch.events.length < 1 || batch.events.length > MAX_BATCH_SIZE) throw new IngestionError(400, 'INVALID_BATCH')
    if (batch.nodeId !== actor.nodeId || batch.branchId !== actor.branchId) throw new IngestionError(403, 'NODE_SCOPE_MISMATCH')
    const ids = batch.events.map(item => item?.event?.eventId).filter(id => typeof id === 'string')
    if (new Set(ids).size !== ids.length) throw new IngestionError(400, 'DUPLICATE_BATCH_IDS')
    const results = []
    for (const [index, item] of batch.events.entries()) {
      const eventId = typeof item?.event?.eventId === 'string' ? item.event.eventId : null
      let record
      try { record = validateSubmission(item) } catch {
        results.push({ index, eventId, status: 'rejected', code: 'INVALID_EVENT', retryable: false }); continue
      }
      const e = record.envelope
      if (e.nodeId !== actor.nodeId || e.branchId !== actor.branchId || !actor.deviceIds.includes(e.deviceId)) {
        results.push({ index, eventId, status: 'rejected', code: 'NODE_SCOPE_MISMATCH', retryable: false }); continue
      }
      let policy
      try {
        policy = authorizeDeviceEvent(e, { ...actor, devicePolicies: normalizeDevicePolicies(actor) })
      } catch {
        results.push({ index, eventId, status: 'rejected', code: 'DEVICE_POLICY_MISMATCH', retryable: false, blocked: true }); continue
      }
      if (policy.origin === 'physical' && !this.physicalEnabled) {
        results.push({ index, eventId, status: 'rejected', code: 'PHYSICAL_INGESTION_DISABLED', retryable: false, blocked: true }); continue
      }
      record.authorizedOrigin = policy.origin
      try {
        const result = await this.repository.accept(record)
        if (result.conflict) {
          results.push({ index, eventId, status: 'rejected', code: 'EVENT_CONFLICT', retryable: false })
        } else {
          results.push({ index, eventId, status: result.duplicate ? 'duplicate' : 'accepted', retryable: false,
            processingStatus: result.acceptanceStage === 'queue' ? 'not_started' : 'pending', receipt: { contractVersion: 1, eventId, nodeId: actor.nodeId,
              canonicalEventId: result.eventId, acceptanceStage: result.acceptanceStage || 'inbox', acceptance: 'durable', receiptId: result.receiptId, acceptedAt: result.acceptedAt } })
        }
      } catch {
        results.push({ index, eventId, status: 'retry', code: 'INGESTION_UNAVAILABLE', retryable: true })
      }
    }
    return { contractVersion: INGESTION_VERSION, results }
  }
}
