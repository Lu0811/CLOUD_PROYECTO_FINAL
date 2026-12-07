import http from 'node:http'
import { DeviceAdapter } from './device-adapter.js'
import { EVENT_CONTRACT_VERSION, sha256 } from '../contracts/event.js'
import { normalizeTimestamp } from '../contracts/timestamp.js'

/**
 * Physical device adapter: receives attendance records from a ZKTeco device
 * via the ADMS/iClock push protocol over HTTP on the local network.
 *
 * The ZKTeco sends:
 *   GET  /iclock/cdata?SN=xxx        → handshake
 *   POST /iclock/cdata?SN=xxx        → attendance lines (tab-separated)
 *   GET  /iclock/getrequest?SN=xxx   → poll for commands
 *   POST /iclock/devicecmd?SN=xxx    → command responses
 *
 * Each attendance line: employeeId\tYYYY-MM-DD HH:mm:ss\tverifyType\tstatus\tworkCode
 */
export class AdmsDevice extends DeviceAdapter {
  constructor({ port = 8080, workerIds = [], logger = () => {}, ...identity }) {
    super(identity)
    this.port = port
    this.workerIds = new Set(workerIds)
    this.logger = logger
    this.buffer = []
    this.server = null
    this.deviceSn = null
  }

  async start() {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => this._handle(req, res))
      this.server.listen(this.port, '0.0.0.0', () => {
        this.logger({ event: 'adms_listening', port: this.port })
        resolve()
      })
      this.server.once('error', reject)
    })
  }

  _param(url, key) {
    try { return new URL(url, 'http://localhost').searchParams.get(key) } catch { return null }
  }

  _handle(req, res) {
    const path = req.url?.split('?')[0] || ''
    const sn = this._param(req.url, 'SN') || this._param(req.url, 'sn') || ''

    if (path === '/iclock/cdata' && req.method === 'GET') {
      this._handleHandshake(sn, req, res)
    } else if (path === '/iclock/cdata' && req.method === 'POST') {
      this._handleData(sn, req, res)
    } else if (path === '/iclock/getrequest') {
      if (sn) this.deviceSn = sn
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      res.end('OK')
    } else if (path === '/iclock/devicecmd') {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      res.end('OK')
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' })
      res.end('Not Found')
    }
  }

  _handleHandshake(sn, req, res) {
    if (sn) this.deviceSn = sn
    const options = this._param(req.url, 'options') || ''
    this.logger({ event: 'adms_handshake', sn, model: options, ip: req.socket.remoteAddress })

    const response = [
      'GET OPTION FROM: ' + sn,
      'Stamp=9999',
      'OpStamp=9999',
      'ErrorDelay=30',
      'Delay=10',
      'TransTimes=00:00;14:05',
      'TransInterval=60',
      'TransFlag=TransData AttLog\tOpLog\tAttPhoto\tEnrollUser\tEnrollFP\tFaceEnroll',
      'Realtime=1',
      'Encrypt=0'
    ].join('\r\n')

    res.writeHead(200, { 'Content-Type': 'text/plain' })
    res.end(response)
  }

  _handleData(sn, req, res) {
    if (sn) this.deviceSn = sn
    let body = ''
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      const lines = body.split('\n').map(l => l.trim()).filter(Boolean)
      let count = 0
      for (const line of lines) {
        const event = this._parseLine(line, sn)
        if (event) {
          this.buffer.push(event)
          count++
        }
      }
      this.logger({ event: 'adms_data_received', sn, lines: lines.length, parsed: count })
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      res.end(`OK: ${count}`)
    })
    req.on('error', () => {
      res.writeHead(500, { 'Content-Type': 'text/plain' })
      res.end('ERR')
    })
  }

  _parseLine(line, sn) {
    const parts = line.split('\t')
    if (parts.length < 2) return null

    const employeeId = (parts[0] || '').trim()
    const timestamp = (parts[1] || '').trim()
    if (!employeeId || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(timestamp)) return null

    const { nodeId, branchId, deviceId, timezone } = this.identity
    const sourceId = `adms-${sha256(JSON.stringify([sn || deviceId, employeeId, timestamp]))}`

    let occurredAtUtc
    try {
      occurredAtUtc = normalizeTimestamp(timestamp, timezone)
    } catch {
      this.logger({ event: 'adms_invalid_timestamp', employeeId, timestamp })
      return null
    }

    const workerId = this._resolveWorkerId(employeeId)

    return {
      contractVersion: EVENT_CONTRACT_VERSION,
      eventId: 'evt-' + sha256(JSON.stringify([nodeId, branchId, deviceId, sourceId])),
      nodeId,
      branchId,
      deviceId,
      workerId,
      sourceId,
      occurredAt: timestamp,
      sourceTimezone: timezone,
      occurredAtUtc,
      payload: {
        simulated: false,
        direction: 'unknown',
        source: 'physical',
        deviceSn: sn || null,
        rawEmployeeId: employeeId,
        verifyType: parts[2] != null ? Number(parts[2]) : null,
        deviceStatus: parts[3] != null ? Number(parts[3]) : null
      }
    }
  }

  _resolveWorkerId(employeeId) {
    // The ZKTeco employee ID corresponds to a worker ID in the catalog.
    // Convention: the catalog uses "worker-demo-XXX" where XXX matches the device ID.
    // If a direct match exists in the known worker IDs, use it.
    if (this.workerIds.has(employeeId)) return employeeId
    // Try the worker-demo-XXX convention
    const demoId = `worker-demo-${employeeId}`
    if (this.workerIds.has(demoId)) return demoId
    // Return raw ID — the processor will reject it as UNKNOWN_WORKER if not in catalog
    return employeeId
  }

  async read() {
    const events = this.buffer.splice(0)
    return events
  }

  async close() {
    if (this.server) {
      await new Promise(resolve => this.server.close(resolve))
      this.server = null
    }
  }
}
