import http from 'node:http'
import { isIP } from 'node:net'
import { DeviceAdapter } from './device-adapter.js'
import { normalizeDevicePolicies } from '../contracts/device-policy.js'
import { parseAttlogLine } from '../contracts/physical.js'

/** Local ATTLOG receiver. The injected receiveBatch returns only after SQLite COMMIT.
 * No confirmed record is owned by RAM, and no labor rules run on this path.
 */
export class AdmsDevice extends DeviceAdapter {
  constructor({ port = 8080, host = '0.0.0.0', devicePolicy, allowedIps = [], receiveBatch,
    maxBodyBytes = 256 * 1024, maxRecords = 1000, maxRequests = 4, logger = () => {}, ...identity }) {
    super(identity)
    this.policy = normalizeDevicePolicies({ deviceIds: [this.identity.deviceId], devicePolicies: [devicePolicy] })[0]
    if (this.policy.origin !== 'physical' || this.policy.timezone !== this.identity.timezone || typeof receiveBatch !== 'function' ||
        !allowedIps.length || allowedIps.some(ip => !isIP(ip)) ||
        !Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1 || maxBodyBytes > 512 * 1024 ||
        !Number.isSafeInteger(maxRecords) || maxRecords < 1 || maxRecords > 1000 ||
        !Number.isSafeInteger(maxRequests) || maxRequests < 1 || maxRequests > 16) throw new TypeError('Invalid ADMS receiver configuration')
    Object.assign(this, { port, host, receiveBatch, maxBodyBytes, maxRecords, maxRequests, logger })
    this.allowedIps = new Set(allowedIps.map(ip => ip.replace(/^::ffff:/, '')))
    this.activeRequests = 0
    this.closing = false
    this.server = null
  }

  async start() {
    await new Promise((resolve, reject) => {
      this.server = http.createServer({ maxHeaderSize: 8192, requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
        this._handle(req, res).catch(() => {
          if (!res.headersSent) this._reply(res, 500, 'ERR')
          else res.destroy()
        })
      })
      this.server.setTimeout(15000, socket => socket.destroy())
      this.server.maxConnections = this.maxRequests + 4
      this.server.once('error', reject)
      this.server.listen(this.port, this.host, resolve)
    })
    this.logger({ event: 'adms_listening', port: this.server.address().port })
  }

  _reply(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store', Connection: 'close' })
    res.end(body)
  }

  async _handle(req, res) {
    const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '')
    const url = new URL(req.url, 'http://localhost')
    const sn = url.searchParams.get('SN') || url.searchParams.get('sn')
    if (this.closing) return this._reply(res, 503, 'ERR')
    if (!this.allowedIps.has(ip) || sn !== this.policy.serialNumber) return this._reply(res, 403, 'ERR')
    if (req.method === 'GET' && url.pathname === '/iclock/cdata') {
      // Stamps/replay semantics must be verified against the actual firmware.
      return this._reply(res, 200, ['GET OPTION FROM: ' + sn, 'Stamp=0', 'OpStamp=0',
        'ErrorDelay=30', 'Delay=10', 'TransTimes=00:00;14:05', 'TransInterval=60',
        'TransFlag=TransData AttLog', 'Realtime=1', 'Encrypt=0'].join('\r\n'))
    }
    if ((req.method === 'GET' && url.pathname === '/iclock/getrequest') ||
        (req.method === 'POST' && url.pathname === '/iclock/devicecmd')) return this._reply(res, 200, 'OK')
    if (req.method !== 'POST' || url.pathname !== '/iclock/cdata') return this._reply(res, 404, 'Not Found')
    if (url.searchParams.get('table') !== 'ATTLOG' || (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')) {
      return this._reply(res, 400, 'ERR')
    }
    if (this.activeRequests >= this.maxRequests) return this._reply(res, 503, 'ERR')
    const length = req.headers['content-length']
    if (length && (!/^\d+$/.test(length) || Number(length) > this.maxBodyBytes)) return this._reply(res, 413, 'ERR')
    this.activeRequests++
    try {
      const chunks = []
      let bytes = 0
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > this.maxBodyBytes) { this._reply(res, 413, 'ERR'); return }
        chunks.push(chunk)
      }
      let events
      try {
        const body = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
        const lines = body.split('\n')
        if (lines.at(-1) === '') lines.pop()
        if (!lines.length || lines.length > this.maxRecords) throw new Error('INVALID_BATCH')
        events = lines.map(line => parseAttlogLine(line, this.identity, sn))
      } catch { return this._reply(res, 400, 'ERR') }
      let results
      try { results = await this.receiveBatch(events) }
      catch (error) {
        const conflict = ['EVENT_ID_CONFLICT', 'SOURCE_ID_CONFLICT', 'EVENT_SCOPE_CONFLICT'].includes(error.code)
        this.logger({ event: 'adms_batch_failed', code: conflict ? 'EVENT_CONFLICT' : 'STORAGE_FAILURE' })
        return this._reply(res, conflict ? 409 : 503, 'ERR')
      }
      // This is a receipt count, not a count of newly inserted records.
      this.logger({ event: 'adms_batch_committed', received: events.length, inserted: results.filter(r => r.inserted).length })
      this._reply(res, 200, `OK: ${events.length}`)
    } finally { this.activeRequests-- }
  }

  // Push callbacks have already persisted each event; polling never drains RAM.
  async read() { return [] }

  async close() {
    this.closing = true
    if (!this.server) return
    const server = this.server
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
    this.server = null
  }
}
