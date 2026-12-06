import { test } from 'node:test'
import assert from 'node:assert/strict'
import mysql from 'mysql2/promise'
import { readFileSync } from 'node:fs'
import { MysqlFogRepository } from '../../../backend/src/fog/mysql-repository.js'
import { SimulatedDevice } from '../../../fog/src/adapters/simulated-device.js'
import { toSubmission, validateSubmission } from '../../../fog/src/contracts/ingestion.js'
import { processEvent } from '../src/processing.js'
import { createConsumer } from '../src/handler.js'
import { replayPending } from '../replay.mjs'
test('real MySQL transactions, concurrent idempotency, partial failure and controlled replay',async()=>{
 if(process.env.NODE_ENV!=='test'||process.env.DATABASE_URL||!process.env.FOG_CONSUMER_TEST_PASSWORD||!/^[a-f0-9]{64}$/.test(process.env.FOG_CONSUMER_TEST_MARKER||''))throw Error('Isolated runner required')
 const pool=mysql.createPool({host:'127.0.0.1',port:33061,user:'fog_test',password:process.env.FOG_CONSUMER_TEST_PASSWORD,database:'fog_processing_test',connectionLimit:4,multipleStatements:true,dateStrings:true})
 try{
 let ready=false
 for(let i=0;i<90;i++){try{await pool.query('SELECT 1');ready=true;break}catch{await new Promise(r=>setTimeout(r,1000))}}
 assert.ok(ready)
 await pool.query('CREATE TABLE fog_test_guard(marker CHAR(64))');await pool.execute('INSERT INTO fog_test_guard VALUES(?)',[process.env.FOG_CONSUMER_TEST_MARKER])
 for(const name of ['010_fog_ingestion.sql','012_fog_processing.sql'])await pool.query(readFileSync(new URL('../../../database/migrations/'+name,import.meta.url),'utf8'))
 const identity={nodeId:'fog-test',branchId:'test',deviceId:'sim-test',timezone:'America/Lima',workers:['worker-demo-001']}
 const wire=(await new SimulatedDevice(identity).read({count:300})).map(toSubmission)
 const repo=new MysqlFogRepository({pool,processEvent})
 const consumer=createConsumer({getRepository:async()=>repo})
 const msg=(value,id)=>({messageId:id,body:JSON.stringify({...value,contractVersion:1,enqueuedAt:new Date().toISOString()})})
 const one=msg(wire[0],'one')
 for(const result of await Promise.all(Array.from({length:4},()=>consumer({Records:[one]}))))assert.deepEqual(result.batchItemFailures,[])
 assert.equal((await pool.query('SELECT COUNT(*) AS n FROM fog_processing_results'))[0][0].n,1)
 const conflict=toSubmission({...wire[0].event,payload:{...wire[0].event.payload,changed:true}})
 assert.deepEqual((await consumer({Records:[one,msg(conflict,'conflict'),{messageId:'bad',body:'invalid'}]})).batchItemFailures,[{itemIdentifier:'conflict'},{itemIdentifier:'bad'}])
 await pool.query("CREATE TRIGGER force_result_failure BEFORE INSERT ON fog_processing_results FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='isolated failure'")
 assert.equal((await consumer({Records:[msg(wire[1],'failure')]})).batchItemFailures.length,1)
 assert.equal((await pool.execute('SELECT COUNT(*) AS n FROM fog_ingested_events WHERE event_id=?',[wire[1].event.eventId]))[0][0].n,0)
 await pool.query('DROP TRIGGER force_result_failure')
 assert.deepEqual((await consumer({Records:[msg(wire[1],'recovered')]})).batchItemFailures,[])
 const inbox = new MysqlFogRepository({pool})
 for (const value of wire.slice(2)) await inbox.accept(validateSubmission(value))
 assert.equal(await replayPending({pool,nodeId:'fog-test',marker:process.env.FOG_CONSUMER_TEST_MARKER}),298)
 assert.equal(await replayPending({pool,nodeId:'fog-test',marker:process.env.FOG_CONSUMER_TEST_MARKER}),0)
 assert.equal((await pool.query("SELECT COUNT(*) AS n FROM fog_ingested_events WHERE processing_status='processed'"))[0][0].n,300)
 assert.equal((await pool.query('SELECT COUNT(*) AS n FROM fog_processing_results'))[0][0].n,300)
 const bad=toSubmission({...wire[0].event,eventId:'bad-worker-event',sourceId:'bad-worker-source',workerId:'worker-demo-missing'})
 assert.equal((await consumer({Records:[msg(bad,'unknown-worker')]})).batchItemFailures.length,1)
 assert.equal((await pool.execute('SELECT outcome FROM fog_processing_results WHERE event_id=?',[bad.event.eventId]))[0][0].outcome,'failed')
 const failing=createConsumer({getRepository:async()=>{throw Error('DB offline')}})
 assert.deepEqual((await failing({Records:[one]})).batchItemFailures,[{itemIdentifier:'one'}])
 }finally{await pool.end()}
})
