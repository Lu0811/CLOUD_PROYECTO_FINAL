import { validateSubmission } from '../../../fog/src/contracts/ingestion.js'
export function createConsumer({ getRepository, sourceArn, logger = () => {} }) {
  return async (batch, context = {}) => {
    const batchItemFailures = []
    for (const message of batch.Records || []) {
      try {
        if (sourceArn && message.eventSourceARN !== sourceArn) throw new Error('WRONG_QUEUE')
        if (context.getRemainingTimeInMillis && context.getRemainingTimeInMillis() < 5000) throw new Error('BUDGET')
        if (typeof message.body !== 'string' || Buffer.byteLength(message.body) > 1048576) throw new Error('INVALID_MESSAGE')
        const body = JSON.parse(message.body)
        if (body.contractVersion !== 1 || !Number.isFinite(Date.parse(body.enqueuedAt))) throw new Error('INVALID_MESSAGE')
        const record = validateSubmission(body)
        const result = await (await getRepository()).accept(record)
        if (result.conflict || result.processing?.status !== 'processed') throw new Error('PROCESSING_FAILED')
        logger({ event: 'consumer_result', messageId: message.messageId, outcome: result.duplicate ? 'duplicate' : 'processed' })
      } catch {
        batchItemFailures.push({ itemIdentifier: message.messageId })
        logger({ event: 'consumer_result', messageId: message.messageId, outcome: 'retry', code: 'EVENT_NOT_PROCESSED' })
      }
    }
    return { batchItemFailures }
  }
}
