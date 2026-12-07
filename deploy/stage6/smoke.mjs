import assert from 'node:assert/strict'
const base = 'http://frontend:3000'
async function request(path, options = {}) {
  const response = await fetch(base + path, options)
  return { response, body: await response.json() }
}
for (const path of ['/healthz', '/api/health', '/api/ready']) {
  assert.equal((await request(path)).response.status, 200, path)
}
const page = await fetch(base)
assert.equal(page.status, 200)
assert.match(await page.text(), /Sistema de Recursos Humanos/)
assert.equal((await request('/api/employees')).response.status, 401)
const login = await request('/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin_test', password: 'Clave-de-prueba-123' })
})
assert.equal(login.response.status, 200)
const token = login.body.token || login.body.data?.token
assert.ok(token, 'JWT returned')
for (const path of ['/api/auth/me', '/api/employees', '/api/dashboard', '/api/fog/v1/monitoring/nodes', '/api/fog/v1/monitoring/summary', '/api/fog/v1/monitoring/activity']) {
  const result = await request(path, { headers: { Authorization: `Bearer ${token}` } })
  assert.equal(result.response.status, 200, path)
  if (path.endsWith('/nodes')) assert.equal(result.body[0].nodeId, 'stage6-synthetic')
}
const allowed = await request('/api/health', { headers: { Origin: 'http://localhost:3300' } })
assert.equal(allowed.response.headers.get('access-control-allow-origin'), 'http://localhost:3300')
const denied = await request('/api/health', { headers: { Origin: 'https://untrusted.invalid' } })
assert.equal(denied.response.headers.get('access-control-allow-origin'), null)
const legacy = await fetch('http://backend:3001/api/fog/v1/events/batch', {
  method: 'POST', headers: { 'Content-Type': 'application/json',
    'X-Forwarded-Proto': 'https', Authorization: 'Bearer stage6.' + 'a'.repeat(43) }, body: '{}'
})
assert.equal(legacy.status, 503)
assert.equal((await legacy.json()).code, 'INGESTION_DISABLED')
console.log('PASS: production HTML, health/readiness, MySQL, JWT, protected APIs, Monitoring Dashboard APIs, CORS and disabled legacy ingestion')
