import { requiredText } from '../contracts/event.js'

/** Local reference catalog; never an authoritative HR database. */
export function validateCatalog(catalog) {
  if (catalog?.catalogVersion !== 1 || !Array.isArray(catalog.workers) || !catalog.workers.length) {
    throw new TypeError('Expected synthetic worker catalog version 1')
  }
  const ids = new Set()
  for (const worker of catalog.workers) {
    requiredText(worker.id, 'workerId')
    if (ids.has(worker.id)) throw new TypeError('Worker IDs must be unique opaque identifiers')
    ids.add(worker.id)
    if (worker.schedule && (!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(worker.schedule.entryTime) ||
        !Number.isSafeInteger(worker.schedule.toleranceMinutes) || worker.schedule.toleranceMinutes < 0 || worker.schedule.toleranceMinutes > 120)) {
      throw new TypeError('Invalid synthetic reference schedule')
    }
  }
  return structuredClone(catalog)
}
