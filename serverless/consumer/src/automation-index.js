import { getPool, getDeviceAuthorizer, physicalProcessingEnabled } from './database.js'
import { reconcile, createDlqHandler } from './automation.js'
const logger = entry=>console.log(JSON.stringify(entry))
export const reconciliation = async (event,context)=>{
 try {
  return await reconcile({pool:await getPool(),runId:context.awsRequestId,
   authorizeEvent:await getDeviceAuthorizer(),physicalEnabled:physicalProcessingEnabled(),
   limit:Number(process.env.RECONCILIATION_LIMIT||50),nodeIds:JSON.parse(process.env.FOG_MONITORED_NODE_IDS||'[]'),logger,
   remaining:()=>context.getRemainingTimeInMillis()})
 }catch{
  logger({event:'reconciliation_failed',code:'RECONCILIATION_FAILED'})
  throw Error('RECONCILIATION_FAILED')
 }
}
export const dlq = createDlqHandler({getPool,sourceArn:process.env.FOG_DLQ_ARN,logger})
