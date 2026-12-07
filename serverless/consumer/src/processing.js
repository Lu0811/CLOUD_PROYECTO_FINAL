import { normalizeTimestamp } from '../../../fog/src/contracts/timestamp.js'
import { readFileSync } from 'node:fs'
import { validatePhysicalEvent } from '../../../fog/src/contracts/physical.js'
const catalog = JSON.parse(readFileSync(new URL('../../../fog/config/workers.example.json', import.meta.url)))
export function classify(event, { policy, physicalEnabled = false } = {}) {
  if (policy?.origin === 'physical') {
    if (!physicalEnabled) throw new Error('PHYSICAL_PROCESSING_DISABLED')
    validatePhysicalEvent(event)
    return { ruleVersion: 'physical-receipt-v1', preliminary: false, scope: 'physical_punch_receipt',
      status: 'processed', outcome: 'received', code: 'PHYSICAL_PUNCH_RECEIVED', direction: 'unknown',
      attendance: 'not_evaluated', pairing: 'not_evaluated', workerResolution: 'pending_review',
      authorizedOrigin: 'physical', occurredAtUtc: event.occurredAtUtc }
  }
  const base = { ruleVersion: 'synthetic-cloud-v1', preliminary: false, scope: 'synthetic_fog_only', pairing: 'not_evaluated' }
  const fail = code => ({ ...base, status: 'failed', code })
  if (event.payload.simulated !== true || !event.workerId.startsWith('worker-demo-')) return fail('REAL_PROCESSING_NOT_ENABLED')
  if (!catalog.workers.some(worker => worker.id === event.workerId)) return fail('UNKNOWN_SYNTHETIC_WORKER')
  try { if (normalizeTimestamp(event.occurredAt, event.sourceTimezone) !== event.occurredAtUtc) return fail('TIMESTAMP_MISMATCH') }
  catch { return fail('INVALID_SOURCE_TIME') }
  const direction = event.payload.direction
  if (direction !== undefined && !['entry', 'exit', 'unknown'].includes(direction)) return fail('INVALID_DIRECTION')
  return { ...base, status: 'processed', direction: direction || 'unknown', outcome: ['entry','exit'].includes(direction) ? 'validated_' + direction : 'undetermined',
    code: ['entry','exit'].includes(direction) ? 'CONSISTENT_SYNTHETIC_PUNCH' : 'DIRECTION_UNDETERMINED', occurredAtUtc: event.occurredAtUtc, catalogVersion: catalog.catalogVersion }
}
export async function processEvent(connection, eventId, record, { authorizeEvent, physicalEnabled = false } = {}) {
  // Runtime always supplies the registry authorizer. The default remains a
  // synthetic-only path for existing isolated replay tooling, never physical.
  const policy = authorizeEvent ? authorizeEvent(record.envelope) : null
  if (policy?.origin === 'physical' && !physicalEnabled) throw new Error('PHYSICAL_PROCESSING_DISABLED')
  if (policy) record.authorizedOrigin = policy.origin
  const [state] = await connection.execute('SELECT processing_status FROM fog_ingested_events WHERE event_id=? FOR UPDATE',[eventId])
  if (state[0]?.processing_status === 'dead_letter') return {status:'dead_letter'}
  const [existing] = await connection.execute('SELECT outcome,result_json FROM fog_processing_results WHERE event_id=? FOR UPDATE', [eventId])
  if (existing.length) return { status: existing[0].outcome }
  const result = classify(record.envelope, { policy, physicalEnabled })
  await connection.execute('INSERT INTO fog_processing_results(event_id,rule_version,outcome,result_json,processed_at) VALUES(?,?,?,?,UTC_TIMESTAMP(3))', [eventId,result.ruleVersion,result.status,JSON.stringify(result)])
  await connection.execute('UPDATE fog_ingested_events SET processing_status=? WHERE event_id=?', [result.status,eventId])
  return result
}
