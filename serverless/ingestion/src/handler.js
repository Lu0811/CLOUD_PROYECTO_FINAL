import { createNodeAuthenticator } from '../../../backend/src/fog/node-auth.js'
import { FogIngestionService } from '../../../backend/src/fog/ingestion-service.js'
import { MAX_BODY_BYTES } from '../../../fog/src/contracts/ingestion.js'
export function createHandler({ loadRegistry, publish, clock = () => new Date().toISOString(), enabled = () => true, physicalEnabled = () => false, logger = () => {} }) {
  const reply = (statusCode, body) => ({ statusCode, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }, body: JSON.stringify(body) })
  return async (request, context = {}) => {
    if (request.version !== '2.0' || request.requestContext?.http?.method !== 'POST' || request.rawPath !== '/api/fog/v1/events/batch') return reply(404, { code: 'NOT_FOUND' })
    if (!enabled()) return reply(503, { code: 'INGESTION_DISABLED', retryable: true })
    let authenticate
    try { authenticate = createNodeAuthenticator(await loadRegistry()) } catch { return reply(503, { code: 'AUTH_UNAVAILABLE', retryable: true }) }
    const headers = Object.fromEntries(Object.entries(request.headers || {}).map(([key,value]) => [key.toLowerCase(),value]))
    const actor = authenticate(headers.authorization)
    if (!actor) return reply(401, { code: 'INVALID_NODE_CREDENTIAL', retryable: false })
    if (!/^application\/json(?:;|$)/i.test(headers['content-type'] || '')) return reply(415, { code: 'JSON_REQUIRED', retryable: false })
    if (typeof request.body !== 'string' || request.body.length > MAX_BODY_BYTES * 2) return reply(413, { code: 'PAYLOAD_TOO_LARGE', retryable: false })
    const body = Buffer.from(request.body, request.isBase64Encoded ? 'base64' : 'utf8')
    if (body.length > MAX_BODY_BYTES) return reply(413, { code: 'PAYLOAD_TOO_LARGE', retryable: false })
    let batch
    try { batch = JSON.parse(body.toString('utf8')) } catch { return reply(400, { code: 'INVALID_JSON', retryable: false }) }
    const repository = { accept: async record => {
      if (context.getRemainingTimeInMillis && context.getRemainingTimeInMillis() < 2500) throw new Error('Budget exhausted')
      const acceptedAt = clock()
      const result = await publish({ contractVersion: 1, event: record.envelope, payloadHash: record.payloadHash,
        contentHash: record.contentHash, localResult: record.resultJson === null ? null : JSON.parse(record.resultJson), enqueuedAt: acceptedAt })
      if (!result?.MessageId) throw new Error('No SQS confirmation')
      return { eventId: record.envelope.eventId, receiptId: result.MessageId, acceptedAt: clock(), acceptanceStage: 'queue' }
    } }
    try {
      const result = await new FogIngestionService({ repository, physicalEnabled: physicalEnabled() }).ingestBatch(batch, actor)
      logger({ event: 'ingestion_completed', accepted: result.results.filter(r => r.receipt).length, total: result.results.length })
      return reply(200, result)
    } catch (error) { return reply(error.status || 503, { code: error.status ? error.code : 'INGESTION_UNAVAILABLE', retryable: !error.status }) }
  }
}
