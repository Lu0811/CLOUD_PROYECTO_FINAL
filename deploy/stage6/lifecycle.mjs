// Host-only test for the named disposable Compose stack. No production endpoints.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const compose = ['compose', '-f', 'compose.stage6.yaml']
const docker = args => execFileSync('docker', args, { encoding: 'utf8' })
const resetLimits = () => docker([...compose, 'exec', '-T', 'backend', 'node', '--input-type=module', '-e',
  "import pool from './src/config/db.js'; await pool.query('DELETE FROM login_rate_limits'); await pool.end()"])
const ids = ['backend', 'frontend'].map(service => docker([...compose, 'ps', '-q', service]).trim())
resetLimits()
const base = 'http://127.0.0.1:3300'
const login = username => fetch(base + '/api/auth/login', { method: 'POST',
  headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password: 'Clave-de-prueba-123' }) })
const response = await login('admin_test')
assert.equal(response.status, 200)
const { token } = await response.json()
assert.ok(token)
for (let i = 0; i < 5; i++) assert.equal((await login('stage6-missing')).status, 401)
try {
  docker([...compose, 'stop', 'frontend', 'backend'])
  for (const service of ['frontend', 'backend']) {
    const id = docker([...compose, 'ps', '-a', '-q', service]).trim()
    assert.equal(docker(['inspect', '--format', '{{.State.ExitCode}}', id]).trim(), '0')
    const logs = docker([...compose, 'logs', '--no-color', service])
    assert.match(logs, /shutdown complete/)
  }
} finally { docker(['start', ...ids]) }
let ready = false
for (let i = 0; i < 100; i++) {
  try { ready = (await fetch(base + '/api/ready', { signal: AbortSignal.timeout(1000) })).ok } catch {}
  if (ready) break
  await new Promise(resolve => setTimeout(resolve, 200))
}
assert.equal(ready, true)
assert.equal((await fetch(base + '/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })).status, 200)
const blocked = await login('stage6-missing')
assert.equal(blocked.status, 429)
assert.ok(Number(blocked.headers.get('retry-after')) > 0)
resetLimits()
console.log('PASS: both services exit 0 on SIGTERM, recover, retain JWT sessions and preserve shared login throttling across restart')
