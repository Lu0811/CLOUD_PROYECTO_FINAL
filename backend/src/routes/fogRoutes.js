import { Router, json } from 'express'
import { MAX_BODY_BYTES } from '../../../fog/src/contracts/ingestion.js'

export function createFogRouter({ service, authenticate, monitoring, ingestionEnabled = true }) {
  const router = Router()
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' })
    if (!req.secure) return res.status(426).json({ code: 'HTTPS_REQUIRED', retryable: false })
    req.fogNode = authenticate(req.headers.authorization)
    if (!req.fogNode) return res.status(401).json({ code: 'INVALID_NODE_CREDENTIAL', retryable: false })
    next()
  })
  router.post('/v1/heartbeat', json({ limit: 8192 }), async (req, res) => {
    if (!monitoring) return res.sendStatus(503)
    try { res.json(await monitoring.heartbeat(req.body, req.fogNode)) }
    catch (error) { res.status(error.message === 'INVALID_TELEMETRY' ? 400 : 503).json({ code: error.message === 'INVALID_TELEMETRY' ? 'INVALID_TELEMETRY' : 'MONITORING_UNAVAILABLE' }) }
  })
  router.post('/v1/events/batch', json({ limit: MAX_BODY_BYTES, strict: true }), async (req, res) => {
    if (!ingestionEnabled) return res.status(503).json({ code: 'INGESTION_DISABLED', retryable: true })
    try { res.json(await service.ingestBatch(req.body, req.fogNode)) }
    catch (error) { res.status(error.status || 503).json({ code: error.status ? error.code : 'INGESTION_UNAVAILABLE', retryable: error.status ? error.retryable : true }) }
  })
  router.use((error, req, res, next) => {
    res.status(error.type === 'entity.too.large' ? 413 : 400).json({ code: error.type === 'entity.too.large' ? 'PAYLOAD_TOO_LARGE' : 'INVALID_JSON', retryable: false })
  })
  return router
}
