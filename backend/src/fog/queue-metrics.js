import { SQSClient, GetQueueAttributesCommand } from '@aws-sdk/client-sqs'
let client, cached, expires=0, inflight
export async function readQueueMetrics(){
 const urls=[process.env.FOG_MAIN_QUEUE_URL,process.env.FOG_DLQ_QUEUE_URL]
 if(!urls.some(Boolean))return {queueDepth:null,dlqDepth:null,queueMetricsAt:null}
 if(cached&&Date.now()<expires)return cached
 if(inflight)return inflight
 inflight=(async()=>{
  client ||= new SQSClient({region:process.env.AWS_REGION,maxAttempts:1})
  const values=await Promise.all(urls.map(async url=>{
   if(!url)return null
   try{
    const response=await client.send(new GetQueueAttributesCommand({QueueUrl:url,AttributeNames:['ApproximateNumberOfMessages']}),{abortSignal:AbortSignal.timeout(1500)})
    const raw=response.Attributes?.ApproximateNumberOfMessages
    return /^\d+$/.test(raw||'')?Number(raw):null
   }catch{return null}
  }))
  cached={queueDepth:values[0],dlqDepth:values[1],queueMetricsAt:new Date().toISOString()};expires=Date.now()+60000
  return cached
 })().finally(()=>{inflight=null})
 return inflight
}
