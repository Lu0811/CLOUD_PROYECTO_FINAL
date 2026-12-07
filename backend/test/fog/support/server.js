// Disposable TLS ingestion bootstrap. Does not import the production app or environment.
import https from 'node:https'
import { readFileSync } from 'node:fs'
import express from 'express'
import { isolatedPool } from './isolation.js'
import { createFogRuntime } from '../../../src/fog/runtime.js'

const pool = await isolatedPool()
const app = express()
app.disable('x-powered-by')
app.get('/health', (req, res) => res.json({ isolated: true }))
app.use('/api/fog', createFogRuntime({ pool, nodeAuthJson: process.env.FOG_INGESTION_NODE_AUTH_JSON }))
const server = https.createServer({ key: readFileSync(process.env.FOG_TEST_TLS_KEY_FILE),
  cert: readFileSync(process.env.FOG_TEST_TLS_CERT_FILE) }, app)
server.listen(3443, '0.0.0.0', () => console.log(JSON.stringify({ event: 'isolated_ingestion_ready' })))
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(async () => { await pool.end(); process.exitCode = 0 }))
