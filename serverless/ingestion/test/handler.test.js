import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHandler } from '../src/handler.js'
import { hashNodeToken } from '../../../backend/src/fog/node-auth.js'
import { SimulatedDevice } from '../../../fog/src/adapters/simulated-device.js'
import { toSubmission } from '../../../fog/src/contracts/ingestion.js'
const token = 'test.' + 'a'.repeat(43)
const actor = { keyId:'test', nodeId:'fog-test',branchId:'test',deviceIds:['sim-test'],tokenHashes:[hashNodeToken(token)] }
const events = (await new SimulatedDevice({nodeId:actor.nodeId,branchId:actor.branchId,deviceId:'sim-test',timezone:'America/Lima',workers:['worker-demo-001']}).read({count:2})).map(toSubmission)
const request = {version:'2.0',rawPath:'/api/fog/v1/events/batch',requestContext:{http:{method:'POST'}},headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({contractVersion:1,nodeId:actor.nodeId,branchId:actor.branchId,events})}
test('authenticated queue acceptance preserves envelope and reports partial failure without false ACK',async()=>{
 let n=0
 const handler=createHandler({loadRegistry:async()=>[actor],publish:async message=>{assert.deepEqual(message.event,events[n].event);if(n++===1)throw new Error('SQS unavailable');return {MessageId:'queue-receipt'} }})
 const response=await handler(request), data=JSON.parse(response.body)
 assert.equal(response.statusCode,200)
 assert.equal(data.results[0].receipt.acceptanceStage,'queue')
 assert.equal(data.results[0].processingStatus,'not_started')
 assert.equal(data.results[1].status,'retry')
 assert.equal(data.results[1].receipt,undefined)
 assert.equal((await handler({...request,headers:{...request.headers,authorization:'Bearer invalid'}})).statusCode,401)
 assert.equal((await handler({...request,body:JSON.stringify({contractVersion:1,nodeId:'other',branchId:'test',events})})).statusCode,403)
})
test('missing SQS confirmation and exhausted invocation budget leave events retryable',async()=>{
 const disabled=createHandler({enabled:()=>false,loadRegistry:async()=>{throw Error('Should not load')},publish:async()=>{throw Error('Should not publish')}})
 assert.equal((await disabled(request)).statusCode,503)
 const handler=createHandler({loadRegistry:async()=>[actor],publish:async()=>({})})
 for(const context of [{},{getRemainingTimeInMillis:()=>2000}]){
  const data=JSON.parse((await handler(request,context)).body)
  assert.ok(data.results.every(r=>r.status==='retry'&&!r.receipt))
 }
})
