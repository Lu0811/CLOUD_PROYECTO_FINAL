// Servidor de producción (npm start): sirve la app Next.js y reenvía /api al backend.
//
// Así el navegador solo usa un puerto (3000) y la app no depende de la IP de la PC.
// Se usa en lugar de los rewrites de next.config.mjs porque estos no le pasan al
// backend la IP real del dispositivo, que el límite de intentos de login necesita.
//
// Variables opcionales: WEB_PORT (3000), WEB_HOST (0.0.0.0 = toda la red),
// BACKEND_URL (http://127.0.0.1:3001).
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import next from 'next'

const dir = path.dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.WEB_PORT || 3000)
const hostname = process.env.WEB_HOST || '0.0.0.0'
const backend = new URL(process.env.BACKEND_URL || 'http://127.0.0.1:3001')

const app = next({ dev: false, dir, hostname, port })
const handle = app.getRequestHandler()
// Trust only configured ingress networks; leave unset for direct connections.
const ingress = new BlockList()
for (const cidr of (process.env.WEB_TRUST_PROXY || '').split(',').map(value => value.trim()).filter(Boolean)) {
  const [address, prefix] = cidr.split('/')
  const version = isIP(address)
  if (!version) throw new Error('WEB_TRUST_PROXY requires IP addresses or CIDRs')
  const family = version === 6 ? 'ipv6' : 'ipv4'
  if (prefix === undefined) ingress.addAddress(address, family)
  else ingress.addSubnet(address, Number(prefix), family)
}
const trustIngress = address => ingress.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4')
if (!['http:', 'https:'].includes(backend.protocol)) throw new Error('Invalid BACKEND_URL protocol')

function isApiRequest(url = '') {
  return url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')
}

function proxyToBackend(req, res) {
  const headers = { ...req.headers, host: backend.host }
  const trusted = trustIngress(req.socket.remoteAddress, 0)
  headers['x-forwarded-for'] = trusted && req.headers['x-forwarded-for']
    ? `${req.headers['x-forwarded-for']}, ${req.socket.remoteAddress}` : req.socket.remoteAddress
  headers['x-forwarded-host'] = req.headers.host || ''
  headers['x-forwarded-proto'] = trusted && req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'

  const upstream = (backend.protocol === 'https:' ? https : http).request(
    { hostname: backend.hostname, port: backend.port || (backend.protocol === 'https:' ? 443 : 80), method: req.method, path: req.url, headers },
    upstreamRes => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers)
      upstreamRes.pipe(res)
    }
  )
  upstream.setTimeout(30000, () => upstream.destroy(new Error('Upstream timeout')))
  req.on('aborted', () => upstream.destroy())
  upstream.on('error', () => {
    if (res.headersSent) return res.destroy()
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({
      success: false,
      code: 'BACKEND_UNAVAILABLE',
      message: 'El servidor de datos no responde. Intenta de nuevo en unos segundos.'
    }))
  })
  req.pipe(upstream)
}

await app.prepare()

let draining = false
const server = http
  .createServer((req, res) => {
    if (process.env.TRUST_CLOUDFRONT === 'true' && trustIngress(req.socket.remoteAddress) && req.headers['cloudfront-forwarded-proto'] === 'https') req.headers['x-forwarded-proto'] = 'https'
    if (req.url === '/healthz') {
      res.writeHead(draining ? 503 : 200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ status: draining ? 'draining' : 'ok' }))
    }
    if (isApiRequest(req.url)) return proxyToBackend(req, res)
    return handle(req, res)
  })
  .listen(port, hostname, () => {
    console.log(`Sistema RRHH listo en http://${hostname === '0.0.0.0' ? 'localhost' : hostname}:${port} (API -> ${backend.origin})`)
  })

for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => {
  if (draining) return
  draining = true
  console.log(`Received ${signal}; draining HTTP connections`)
  const deadline = setTimeout(() => process.exit(1), 25000)
  deadline.unref()
  server.close(async () => {
    try { await app.close(); console.log('Frontend shutdown complete'); process.exit(0) }
    catch (error) { console.error(error.message); process.exit(1) }
  })
})
