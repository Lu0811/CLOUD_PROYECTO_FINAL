import {FogMonitoring} from '../../../backend/src/fog/monitoring.js'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import mysql from 'mysql2/promise'
import {readFileSync} from 'node:fs'
import {reconcile,archiveDlq,createDlqHandler} from '../src/automation.js'
import {MysqlFogRepository} from '../../../backend/src/fog/mysql-repository.js'
import {processEvent} from '../src/processing.js'
import {SimulatedDevice} from '../../../fog/src/adapters/simulated-device.js'
import {toSubmission,validateSubmission} from '../../../fog/src/contracts/ingestion.js'
test('bounded reconciliation, concurrent idempotency and recoverable DLQ archival',async()=>{
 if(process.env.NODE_ENV!=='test'||process.env.DATABASE_URL||!process.env.FOG_CONSUMER_TEST_PASSWORD)throw Error('Isolated runner required')
 const pool=mysql.createPool({host:'127.0.0.1',port:33061,user:'fog_test',password:process.env.FOG_CONSUMER_TEST_PASSWORD,database:'fog_processing_test',connectionLimit:4,multipleStatements:true,dateStrings:true})
 try{
 let ready=false;for(let i=0;i<90;i++){try{await pool.query('SELECT 1');ready=true;break}catch{await new Promise(r=>setTimeout(r,1000))}}assert.ok(ready)
 for(const file of ['010_fog_ingestion.sql','011_fog_monitoring.sql','012_fog_processing.sql','013_serverless_monitoring.sql'])await pool.query(readFileSync(new URL('../../../database/migrations/'+file,import.meta.url),'utf8'))
 const events=(await new SimulatedDevice({nodeId:'fog-test',branchId:'test',deviceId:'sim-test',timezone:'America/Lima',workers:['worker-demo-001']}).read({count:4})).map(toSubmission)
 const inbox=new MysqlFogRepository({pool}), processor=new MysqlFogRepository({pool,processEvent})
 for(const wire of events.slice(0,3))await inbox.accept(validateSubmission(wire))
 const first=await reconcile({pool,runId:'one',limit:1,nodeIds:['fog-test']})
 assert.equal(first.selected,1);assert.equal(first.processed,1);assert.equal(first.staleNodes,1)
 await Promise.all([reconcile({pool,runId:'two',limit:2}),processor.accept(validateSubmission(events[1]))])
 assert.equal((await reconcile({pool,runId:'repeat',limit:2})).selected,0)
 assert.equal((await pool.query('SELECT COUNT(*) AS n FROM fog_processing_results'))[0][0].n,3)
 const msg=(wire,id)=>({eventSourceARN:'test:dlq',messageId:id,body:JSON.stringify({...wire,contractVersion:1,enqueuedAt:'2026-12-06T00:00:00.000Z'}),attributes:{SentTimestamp:'123'}})
 assert.equal(await archiveDlq(pool,msg(events[0],'processed')),true)
 assert.equal(await archiveDlq(pool,msg(events[0],'processed')),false)
 assert.equal((await pool.execute('SELECT processing_status AS s FROM fog_ingested_events WHERE event_id=?',[events[0].event.eventId]))[0][0].s,'processed')
 await archiveDlq(pool,{eventSourceARN:'test:dlq',messageId:'malformed',body:'not-json'})
 assert.equal((await pool.query("SELECT CONVERT(FROM_BASE64(body_base64) USING utf8mb4) AS body FROM fog_dlq_failures WHERE message_id='malformed'"))[0][0].body,'not-json')
 await inbox.accept(validateSubmission(events[3]));await archiveDlq(pool,msg(events[3],'pending'))
 assert.equal((await processor.accept(validateSubmission(events[3]))).processing.status,'dead_letter')
 assert.equal((await reconcile({pool,runId:'after-dlq',limit:10})).selected,0)
 const handler=createDlqHandler({getPool:async()=>pool,sourceArn:'test:dlq'})
 assert.deepEqual((await handler({Records:[msg(events[0],'processed'),{...msg(events[0],'wrong'),eventSourceARN:'other'}]})).batchItemFailures,[{itemIdentifier:'wrong'}])
 const monitoring=await new FogMonitoring({pool,registry:[]}).read()
 assert.equal(monitoring.summary.automation.dlqRecorded,3)
 assert.equal(monitoring.summary.cloud.deadLetter,1)
 assert.equal(monitoring.summary.cloud.processed,3)
 assert.equal(monitoring.summary.automation.queueDepth,null)
 assert.equal(monitoring.summary.automation.latest.status,'completed')
 const failure=createDlqHandler({getPool:async()=>{throw Error('offline')},sourceArn:'test:dlq'})
 assert.equal((await failure({Records:[msg(events[0],'offline')]})).batchItemFailures.length,1)
 }finally{await pool.end()}
})
