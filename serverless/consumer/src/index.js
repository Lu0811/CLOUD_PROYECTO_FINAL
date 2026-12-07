import { getRepository } from './database.js'
import { createConsumer } from './handler.js'
export const handler = createConsumer({ getRepository, sourceArn: process.env.FOG_INGESTION_QUEUE_ARN || 'unconfigured', logger: entry => console.log(JSON.stringify(entry)) })
