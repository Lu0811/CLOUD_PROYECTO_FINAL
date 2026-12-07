import http from 'node:http'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
const upstream = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'synthetic=ok; Secure; HttpOnly; SameSite=Lax; Path=/' })
  res.end(JSON.stringify({ headers: req.headers, url: req.url }))
})
await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve))
try {
  for (const trusted of [false, true]) {
    const child = spawn(process.execPath, ['/app/server.mjs'], { env: {
      ...process.env, BACKEND_URL: `http://127.0.0.1:${upstream.address().port}`,
      WEB_PORT: '3100', WEB_TRUST_PROXY: trusted ? '127.0.0.1/32' : ''
    }, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', chunk => { output += chunk })
    child.stderr.on('data', chunk => { output += chunk })
    const exit = once(child, 'exit')
    try {
      let ready = false
      for (let i = 0; i < 100; i++) {
        try { ready = (await fetch('http://127.0.0.1:3100/healthz')).ok } catch {}
        if (ready) break
        if (child.exitCode !== null) throw new Error(output)
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      assert.equal(ready, true, output)
      const response = await fetch('http://127.0.0.1:3100/api/probe?synthetic=1', { headers: {
        'X-Forwarded-For': '198.51.100.20', 'X-Forwarded-Proto': process.env.TRUST_CLOUDFRONT === 'true' ? 'http' : 'https',
        'CloudFront-Forwarded-Proto': 'https',
        Cookie: 'synthetic=request', Authorization: 'Bearer synthetic'
      } })
      const body = await response.json()
      assert.equal(body.url, '/api/probe?synthetic=1')
      assert.equal(body.headers.cookie, 'synthetic=request')
      assert.equal(body.headers.authorization, 'Bearer synthetic')
      assert.equal(body.headers['x-forwarded-proto'], trusted ? 'https' : 'http')
      assert.equal(body.headers['x-forwarded-for'], trusted ? '198.51.100.20, 127.0.0.1' : '127.0.0.1')
      assert.match(response.headers.get('set-cookie'), /Secure; HttpOnly; SameSite=Lax/)
    } finally {
      child.kill('SIGTERM')
      const [code, signal] = await exit
      assert.equal(signal, null, output)
      assert.equal(code, 0, output)
      assert.match(output, /Frontend shutdown complete/)
    }
  }
  console.log('PASS: proxy path/query, bearer token, request/response cookies, trusted HTTPS/IP forwarding, spoof rejection and SIGTERM drain')
} finally { await new Promise(resolve => upstream.close(resolve)) }
