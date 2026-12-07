// One independent synthetic SQLite/outbox fixture in /tmp; existing Fog DB unchanged.
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const require=createRequire(new URL('../../backend/package.json',import.meta.url)),mysql=require('mysql2/promise')
const fixture=`
import {loadConfig} from './src/config.js';import {SqliteStore} from './src/storage/sqlite-store.js';import {SimulatedDevice} from './src/adapters/simulated-device.js';import {HttpSyncAdapter} from './src/sync/http-adapter.js';import {SyncWorker} from './src/sync/worker.js';import {mkdtempSync,rmSync} from 'node:fs';import {randomUUID} from 'node:crypto';import assert from 'node:assert/strict';
const cfg=loadConfig();assert.equal(cfg.sync.enabled,true);const dir=mkdtempSync('/tmp/stage63-');const store=new SqliteStore({path:dir+'/events.sqlite',nodeId:cfg.nodeId,branchId:cfg.branchId});try{const [event]=await new SimulatedDevice({...cfg,workers:['worker-demo-001']}).read({count:1,runId:'stage63-'+randomUUID()});store.persistEvent(event);const transport=new HttpSyncAdapter(cfg.sync);const result=await new SyncWorker({store,transport}).runOnce();assert.equal(result.accepted,1);assert.equal(store.getCounters().pending,0);assert.equal(store.getAcceptanceCounters().queueAccepted,1);const replay=await transport.sendBatch([event]);assert.equal(replay.results[0].receipt.acceptanceStage,'queue');console.log(JSON.stringify({eventId:event.eventId,duplicateMessageId:replay.results[0].receipt.receiptId,sqliteAccepted:1,pending:0,synthetic:true}));}finally{store.close();rmSync(dir,{recursive:true,force:true});}`
const result=execFileSync('docker',['exec','-i','hr-fog-cloud-arequipa','node','--input-type=module'],{input:fixture,encoding:'utf8',stdio:['pipe','pipe','pipe']})
const evidence=JSON.parse(result.trim().split('\n').at(-1))
const out=JSON.parse(execFileSync('terraform',['-chdir=infrastructure/terraform','output','-json'],{encoding:'utf8'}))
const secret=JSON.parse(JSON.parse(execFileSync('aws',['--region','us-east-1','secretsmanager','get-secret-value','--secret-id',out.backend_secret_arn.value,'--output','json'],{encoding:'utf8',stdio:['ignore','pipe','pipe']})).SecretString),url=new URL(secret.DATABASE_URL)
const connection=await mysql.createConnection({host:url.hostname,user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),database:out.rds_database_name.value,ssl:{ca:readFileSync(new URL('../../backend/config/rds-global-bundle.crt',import.meta.url)),rejectUnauthorized:true,verifyIdentity:true}})
try{
 let verified=false
 for(let i=0;i<15;i++){
  const [rows]=await connection.execute('SELECT processing_status FROM fog_ingested_events WHERE event_id=?',[evidence.eventId])
  const [[count]]=await connection.execute('SELECT COUNT(*) AS n FROM fog_processing_results WHERE event_id=?',[evidence.eventId])
  const logs=JSON.parse(execFileSync('aws',['--region','us-east-1','logs','filter-log-events','--log-group-name','/aws/lambda/hr-project-dev-fog-consumer','--filter-pattern','"'+evidence.duplicateMessageId+'"','--output','json'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}))
  if(rows[0]?.processing_status==='processed'&&count.n===1&&logs.events.some(e=>{try{return JSON.parse(e.message).outcome==='duplicate'}catch{return e.message.includes('"outcome":"duplicate"')}})){verified=true;break}
  await new Promise(resolve=>setTimeout(resolve,3000))
 }
 assert.equal(verified,true,'consumer processing and duplicate log must both be observed')
 console.log(JSON.stringify({...evidence,processedResults:1,duplicateObserved:true,existingFogDatabaseUntouched:true}))
}finally{await connection.end()}
