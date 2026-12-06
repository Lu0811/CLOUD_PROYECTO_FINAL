// Explicit local-only pending processing; never packaged into Lambda.
import { MysqlFogRepository } from '../../backend/src/fog/mysql-repository.js'
import { validateSubmission } from '../../fog/src/contracts/ingestion.js'
import { processEvent } from './src/processing.js'
export async function replayPending({ pool, nodeId, limit = 300, marker }) {
  if (!nodeId || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000 || !/^[a-f0-9]{64}$/.test(marker || '')) throw new Error('Explicit local replay parameters required')
  const [[identity]] = await pool.query('SELECT DATABASE() AS db, marker FROM fog_test_guard')
  if (identity.db !== 'fog_processing_test' || identity.marker !== marker) throw new Error('Local test database required')
  const [rows] = await pool.query("SELECT event_json,payload_hash,content_hash,local_result_json FROM fog_ingested_events WHERE node_id=? AND simulated=1 AND processing_status='pending' ORDER BY event_id LIMIT ?", [nodeId,limit])
  const parse = value => typeof value === 'string' ? JSON.parse(value) : value
  const repo = new MysqlFogRepository({ pool, processEvent })
  for (const row of rows) {
    const record = validateSubmission({ event:parse(row.event_json),payloadHash:row.payload_hash,contentHash:row.content_hash,localResult:parse(row.local_result_json) })
    const result = await repo.accept(record)
    if (result.conflict || result.processing?.status !== 'processed') throw new Error('Selected event not processed')
  }
  return rows.length
}
