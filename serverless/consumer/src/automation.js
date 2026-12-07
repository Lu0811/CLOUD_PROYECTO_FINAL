import { createHash } from 'node:crypto'
import { validateSubmission } from '../../../fog/src/contracts/ingestion.js'
import { MysqlFogRepository } from '../../../backend/src/fog/mysql-repository.js'
import { processEvent } from './processing.js'
const hash = value => createHash('sha256').update(value).digest('hex')
const parse = value => typeof value === 'string' ? JSON.parse(value) : value
export async function reconcile({ pool, runId, limit = 50, nodeIds = [], freshnessMs = 90000, authorizeEvent, physicalEnabled = false, logger = () => {}, remaining = () => 30000 }) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || nodeIds.length > 100) throw Error('INVALID_CONFIGURATION')
  const summary = { selected:0, processed:0, failed:0, inconsistent:0, staleNodes:0 }
  try {
    if (physicalEnabled && !authorizeEvent) throw Error('DEVICE_REGISTRY_REQUIRED')
    const repo = new MysqlFogRepository({
      pool:{getConnection:async()=>{const c=await pool.getConnection();try{await c.query('SET SESSION innodb_lock_wait_timeout=2');return c}catch(error){c.release();throw error}}},
      authorizeEvent, processEvent: (c, id, record) => processEvent(c, id, record, { authorizeEvent, physicalEnabled })
    })
    // Preserve the entire synthetic budget first. A separate physical budget
    // uses the same existing composite index; no queue/table or historical redrive.
    summary.syntheticProcessed = 0
    summary.physicalReceived = 0
    for (const simulated of physicalEnabled ? [1, 0] : [1]) {
      const [rows] = await pool.query("SELECT event_id,event_json,payload_hash,content_hash,local_result_json,simulated FROM fog_ingested_events WHERE processing_status='pending' AND simulated=? ORDER BY ingested_at LIMIT ?",[simulated,limit])
      for (const row of rows) {
        if(remaining()<5000)break
        summary.selected++
        const result = await repo.accept(validateSubmission({event:parse(row.event_json),payloadHash:row.payload_hash,contentHash:row.content_hash,localResult:parse(row.local_result_json)}))
        if(result.conflict)summary.inconsistent++
        else if(result.processing?.status==='processed') {
          summary.processed++
          if (simulated) summary.syntheticProcessed++
          else summary.physicalReceived++
        } else summary.failed++
      }
    }
    const [inconsistent] = await pool.query("SELECT f.event_id FROM (SELECT event_id FROM fog_ingested_events WHERE processing_status='processed' ORDER BY ingested_at LIMIT ?) f LEFT JOIN fog_processing_results r ON r.event_id=f.event_id WHERE r.event_id IS NULL",[limit])
    summary.inconsistent += inconsistent.length
    if(nodeIds.length){
      const [heartbeats] = await pool.query('SELECT node_id,received_at FROM fog_node_snapshots WHERE node_id IN (?)',[nodeIds])
      summary.staleNodes=nodeIds.filter(id=>{const row=heartbeats.find(r=>r.node_id===id);return !row || Date.now()-Date.parse(String(row.received_at).replace(' ','T')+'Z')>freshnessMs}).length
    }
    await saveSummary(pool,runId,'completed',summary)
    logger({event:'reconciliation_completed',...summary})
    return summary
  } catch {
    try { await saveSummary(pool,runId,'failed',summary) } catch {}
    logger({event:'reconciliation_failed',code:'RECONCILIATION_FAILED'})
    throw Error('RECONCILIATION_FAILED')
  }
}
async function saveSummary(pool,runId,status,summary){
 await pool.execute('INSERT INTO fog_reconciliation_snapshot(id,run_id,completed_at,status,summary_json) VALUES(1,?,UTC_TIMESTAMP(3),?,?) ON DUPLICATE KEY UPDATE run_id=VALUES(run_id),completed_at=VALUES(completed_at),status=VALUES(status),summary_json=VALUES(summary_json)',[runId,status,JSON.stringify(summary)])
}
export async function archiveDlq(pool,message){
 const body=message.body
 if(typeof body!=='string'||Buffer.byteLength(body)>1048576||!message.messageId||!message.eventSourceARN)throw Error('INVALID_DLQ_RECORD')
 const id=hash(JSON.stringify([message.eventSourceARN,message.messageId])), bodyHash=hash(body)
 let record
 try{const wire=JSON.parse(body);if(wire.contractVersion===1)record=validateSubmission(wire)}catch{}
 const c=await pool.getConnection()
 try{
  await c.query('SET SESSION innodb_lock_wait_timeout=2')
  await c.beginTransaction()
  const [old]=await c.execute('SELECT body_hash FROM fog_dlq_failures WHERE failure_id=? FOR UPDATE',[id])
  if(old.length){if(old[0].body_hash!==bodyHash)throw Error('DLQ_ID_CONFLICT');await c.commit();return false}
  await c.execute('INSERT INTO fog_dlq_failures(failure_id,message_id,source_arn,event_id,node_id,body_hash,body_base64,attributes_json,recorded_at) VALUES(?,?,?,?,?,?,?,?,UTC_TIMESTAMP(3))',[id,message.messageId,message.eventSourceARN,record?.envelope.eventId||null,record?.envelope.nodeId||null,bodyHash,Buffer.from(body).toString('base64'),JSON.stringify({attributes:message.attributes||{},messageAttributes:message.messageAttributes||{}})])
  if(record)await c.execute("UPDATE fog_ingested_events f JOIN fog_event_identifiers i ON i.canonical_event_id=f.event_id SET f.processing_status='dead_letter' WHERE i.event_id=? AND f.content_hash=? AND f.processing_status IN ('pending','failed')",[record.envelope.eventId,record.contentHash])
  await c.commit();return true
 }catch(error){await c.rollback();throw error}finally{c.release()}
}
export function createDlqHandler({getPool,sourceArn,logger=()=>{}}){return async event=>{
 const batchItemFailures=[]
 for(const record of event.Records||[]){try{
  if(record.eventSourceARN!==sourceArn)throw Error('WRONG_QUEUE')
  const created=await archiveDlq(await getPool(),record)
  logger({event:created?'dlq_archived':'dlq_duplicate',messageId:record.messageId})
 }catch{batchItemFailures.push({itemIdentifier:record.messageId});logger({event:'dlq_archive_failed',code:'ARCHIVE_FAILED'})}}
 return {batchItemFailures}
}}
