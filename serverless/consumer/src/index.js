import { getRepository } from './database.js'
import { createConsumer } from './handler.js'
export const handler = createConsumer({ getRepository, logger: entry => console.log(JSON.stringify(entry)) })
