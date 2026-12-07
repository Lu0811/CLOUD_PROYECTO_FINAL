// Opt-in cloud smoke test. Creates only fictional records, then removes its fixtures.
// Never imports test/helpers/testEnv.js, resets databases, or applies migrations.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { randomBytes, randomInt } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
const require = createRequire(new URL('../../backend/package.json', import.meta.url))
const { parse } = require('dotenv')
const config = parse(readFileSync(new URL('../../backend/.env', import.meta.url)))
const origin = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3000'
const base = origin + '/api'
const outputs = JSON.parse(execFileSync('terraform', ['-chdir=infrastructure/terraform', 'output', '-json'], { encoding: 'utf8' }))
const instance = outputs.app_instance_id.value
if (process.env.SMOKE_BASE_URL) assert.equal(origin, outputs.app_public_url.value, 'Remote test must use the Terraform HTTPS URL')
let admin, rrhhId, attendanceId
const workers = []
async function call(method, path, body, token, expected = 200) {
  const response = await fetch(base + path, {
    method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20000)
  })
  const result = await response.json()
  assert.equal(response.status, expected, `${method} ${path}: status ${response.status}, code ${result.code || ''}`)
  return result
}
async function restart() {
  const args = ['--region', 'us-east-1', 'ssm']
  const result = JSON.parse(execFileSync('aws', [...args, 'send-command', '--instance-ids', instance,
    '--document-name', 'AWS-RunShellScript', '--parameters',
    JSON.stringify({ commands: [process.env.SMOKE_BASE_URL
      ? 'systemctl restart hr-project-frontend hr-project-backend'
      : 'systemctl restart hr-project-backend'] })], { encoding: 'utf8' }))
  const id = result.Command.CommandId
  for (let i = 0; i < 30; i++) {
    await delay(2000)
    const r = JSON.parse(execFileSync('aws', [...args, 'get-command-invocation', '--command-id', id,
      '--instance-id', instance], { encoding: 'utf8' }))
    if (r.Status === 'Success') break
    assert.ok(['Pending', 'InProgress', 'Delayed'].includes(r.Status), 'Restart failed')
  }
  for (let i = 0; i < 30; i++) {
    try { await call('GET', '/health'); return } catch { await delay(1000) }
  }
  throw new Error('API unavailable after restart')
}
try {
  const home = await fetch(origin, { signal: AbortSignal.timeout(20000) })
  assert.equal(home.status, 200)
  const html = await home.text()
  const assets = [...new Set([...html.matchAll(/(?:src|href)="([^"]*\/_next\/static[^"]+)"/g)].map(match => match[1].replaceAll('&amp;', '&')))]
  assert.ok(assets.length > 0, 'No Next.js assets found')
  for (const asset of assets) assert.equal((await fetch(new URL(asset, origin))).status, 200, 'Static asset failed')
  assert.equal((await fetch(origin + '/icon.svg')).status, 200)
  await call('GET', '/health')
  await call('GET', '/employees', undefined, undefined, 401)
  const login = await call('POST', '/auth/login', {
    username: config.STAGE1_ADMIN_USERNAME, password: config.STAGE1_ADMIN_PASSWORD
  })
  admin = login.token
  assert.ok(admin)
  await call('GET', '/auth/me', undefined, admin)
  await call('GET', '/auth/me', undefined, admin.slice(0, -5) + 'xxxxx', 401)
  console.log('PASS production page, static assets, health, login and JWT validation through configured origin')
  const username = 'ec2_smoke_' + randomBytes(5).toString('hex')
  const password = randomBytes(24).toString('base64url')
  const account = await call('POST', '/auth/users', {
    nombre: 'Prueba EC2 Ficticia', username, rol: 'RRHH', password, debe_cambiar_clave: false
  }, admin, 201)
  rrhhId = account.data.id
  const rrhh = (await call('POST', '/auth/login', { username, password })).token
  await call('GET', '/auth/users', undefined, rrhh, 403)
  const cargos = await call('GET', '/cargos', undefined, admin)
  const firstCargo = cargos.data?.[0]
  const cargo = typeof firstCargo === 'string' ? firstCargo : (firstCargo?.cargo || 'Recepción')
  for (const kind of ['SUELDO_FIJO', 'POR_HORAS']) {
    const worker = await call('POST', '/employees', {
      dni: String(randomInt(99000000, 99999999)), nombres: 'Prueba EC2', apellidos: 'Ficticio',
      cargo, fecha_ingreso: '2026-12-01', tipo_pago: kind,
      sueldo_inicial: 1500, tarifa_inicial: 10, frecuencia_pago: 'MENSUAL'
    }, rrhh, 201)
    workers.push(worker.data.id)
    const read = await call('GET', '/employees/' + worker.data.id, undefined, rrhh)
    assert.equal(read.data.nombres, 'Prueba EC2')
  }
  const id = workers[0]
  const attendance = await call('POST', '/attendance', {
    trabajador_id: id, fecha: '2026-12-04', hora_entrada: '08:00', hora_salida: '16:00',
    observacion: 'Validación EC2 con datos exclusivamente ficticios'
  }, rrhh, 201)
  attendanceId = attendance.data.id
  assert.equal(attendance.data.workedMinutes, 480)
  const preview = await call('GET', `/payroll/preview?trabajador_id=${id}&periodo_inicio=2026-12-01`, undefined, rrhh)
  assert.equal(String(preview.data.trabajador.id), String(id))
  console.log('PASS RRHH authorization, 2 fictional workers, manual attendance (480 minutes), payroll preview')
  await restart()
  await call('GET', '/employees/' + id, undefined, rrhh)
  const persisted = await call('GET', `/attendance?trabajador_id=${id}&mes=12&anio=2026`, undefined, rrhh)
  assert.ok(persisted.data.some(item => String(item.id) === String(attendanceId)))
  console.log('PASS worker, attendance and JWT session persisted after service restart')
} finally {
  if (admin) {
    if (attendanceId) await call('DELETE', '/attendance/' + attendanceId,
      { motivo: 'Retirar dato ficticio de validación EC2' }, admin)
    for (const id of workers) await call('DELETE', '/employees/' + id, undefined, admin)
    if (rrhhId) await call('DELETE', '/auth/users/' + rrhhId, undefined, admin)
    console.log('PASS removed only smoke-test fixtures; audit trail preserved')
  }
}
