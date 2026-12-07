import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs'
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager'
import { createHandler } from './handler.js'
const options = { region: process.env.AWS_REGION, maxAttempts: 2 }
const sqs = new SQSClient(options), secrets = new SecretsManagerClient(options)
let cache, expires = 0
export const handler = createHandler({
  physicalEnabled: () => process.env.FOG_PHYSICAL_INGESTION_ENABLED === 'true',
  enabled: () => process.env.FOG_INGESTION_ENABLED === 'true',
  loadRegistry: async () => {
    if (cache && Date.now() < expires) return cache
    const result = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.FOG_AUTH_SECRET_ARN }), { abortSignal: AbortSignal.timeout(2000) })
    const value = JSON.parse(result.SecretString)
    if (!Array.isArray(value.FOG_NODE_AUTH)) throw new Error('Invalid registry')
    cache = value.FOG_NODE_AUTH; expires = Date.now() + 30000
    return cache
  },
  publish: message => sqs.send(new SendMessageCommand({ QueueUrl: process.env.INGESTION_QUEUE_URL, MessageBody: JSON.stringify(message) }), { abortSignal: AbortSignal.timeout(1500) }),
  logger: entry => console.log(JSON.stringify(entry))
})
