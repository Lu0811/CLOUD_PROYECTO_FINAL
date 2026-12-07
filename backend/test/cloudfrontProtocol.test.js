import { test } from 'node:test'
import assert from 'node:assert/strict'
process.env.NODE_ENV = 'test'
process.env.JWT_SECRET = 'synthetic-protocol-only-secret-0123456789'
process.env.TRUST_CLOUDFRONT = 'true'
const { createApp } = await import('../src/app.js')
const { default: pool } = await import('../src/config/db.js')
test('CloudFront HTTPS is trusted only through configured ingress', async () => {
  try {
    for (const trusted of [false, true]) {
      process.env.TRUST_PROXY = trusted ? 'loopback' : '10.0.0.0/16'
      const app = createApp()
      app.get('/protocol', (req, res) => res.json({ secure: req.secure }))
      const server = app.listen(0, '127.0.0.1')
      await new Promise(resolve => server.once('listening', resolve))
      try {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/protocol`, { headers: { 'cloudfront-forwarded-proto': 'https', 'x-forwarded-proto': 'http' } })
        assert.equal((await response.json()).secure, trusted)
      } finally { await new Promise(resolve => server.close(resolve)) }
    }
  } finally { await pool.end() }
})
