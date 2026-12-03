// Servidor de producción (npm start): sirve la app Next.js y reenvía /api al backend.
//
// Así el navegador solo usa un puerto (3000) y la app no depende de la IP de la PC.
// Se usa en lugar de los rewrites de next.config.mjs porque estos no le pasan al
// backend la IP real del dispositivo, que el límite de intentos de login necesita.
//
// Variables opcionales: WEB_PORT (3000), WEB_HOST (0.0.0.0 = toda la red),
// BACKEND_URL (http://127.0.0.1:3001).
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import next from 'next'

const dir = path.dirname(fileURLToPath(import.meta.url))
const port = Number(process.env.WEB_PORT || 3000)
const hostname = process.env.WEB_HOST || '0.0.0.0'
const backend = new URL(process.env.BACKEND_URL || 'http://127.0.0.1:3001')

const app = next({ dev: false, dir, hostname, port })
const handle = app.getRequestHandler()

function isApiRequest(url = '') {
  return url === '/api' || url.startsWith('/api/') || url.startsWith('/api?')
}

function proxyToBackend(req, res) {
  const headers = { ...req.headers, host: backend.host }
  // Se reemplaza (no se añade) para que un cliente no pueda hacerse pasar por otra IP.
  headers['x-forwarded-for'] = req.socket.remoteAddress
  headers['x-forwarded-host'] = req.headers.host || ''
  headers['x-forwarded-proto'] = 'http'

  const upstream = http.request(
    { hostname: backend.hostname, port: backend.port || 80, method: req.method, path: req.url, headers },
    upstreamRes => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers)
      upstreamRes.pipe(res)
    }
  )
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

http
  .createServer((req, res) => {
    if (isApiRequest(req.url)) return proxyToBackend(req, res)
    return handle(req, res)
  })
  .listen(port, hostname, () => {
    console.log(`Sistema RRHH listo en http://${hostname === '0.0.0.0' ? 'localhost' : hostname}:${port} (API -> ${backend.origin})`)
  })
