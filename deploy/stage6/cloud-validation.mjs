// Bounded cloud validation: synthetic account/worker only, no schema changes or restarts.
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { randomBytes, randomInt } from 'node:crypto'
import assert from 'node:assert/strict'
const require = createRequire(new URL('../../backend/package.json', import.meta.url))
const mysql = require('mysql2/promise'), bcrypt = require('bcryptjs')
const out = JSON.parse(execFileSync('terraform', ['-chdir=infrastructure/terraform', 'output', '-json'], { encoding: 'utf8' }))
const origin = out.containers_cloudfront_url.value
const secret = JSON.parse(JSON.parse(execFileSync('aws', ['--region','us-east-1','secretsmanager','get-secret-value','--secret-id',out.backend_secret_arn.value,'--output','json'], { encoding:'utf8',stdio:['ignore','pipe','pipe'] })).SecretString)
const url = new URL(secret.DATABASE_URL)
const connection = await mysql.createConnection({host:url.hostname,user:decodeURIComponent(url.username),password:decodeURIComponent(url.password),database:out.rds_database_name.value,ssl:{ca:readFileSync(new URL('../../backend/config/rds-global-bundle.crt',import.meta.url)),rejectUnauthorized:true,verifyIdentity:true}})
let userId, workerId, token
const username = 'ecs_synthetic_'+randomBytes(6).toString('hex'), password = randomBytes(24).toString('base64url')
const request = async (path, options={}) => {
  const response = await fetch(origin+path,{...options,signal:AbortSignal.timeout(20000)})
  const body = await response.json()
  return {response,body}
}
try {
  assert.match(origin,/^https:\/\/[^/]+\.cloudfront\.net$/)
  const [[tls]] = await connection.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'")
  assert.ok(tls.Value)
  for(const path of ['/healthz','/api/health','/api/ready']) assert.equal((await request(path)).response.status,200,path)
  const page=await fetch(origin);assert.equal(page.status,200);const html=await page.text();assert.match(html,/Sistema de Recursos Humanos/)
  const assets=[...new Set([...html.matchAll(/(?:src|href)="([^"]*\/_next\/static[^"]+)"/g)].map(m=>m[1].replaceAll('&amp;','&')))];assert.ok(assets.length)
  for(const asset of assets)assert.equal((await fetch(new URL(asset,origin))).status,200)
  assert.equal((await request('/api/auth/me')).response.status,401)
  const [insert]=await connection.execute("INSERT INTO usuarios(nombre,username,email,password_hash,rol,estado,debe_cambiar_clave) VALUES(?,?,?,?, 'Administrador','Activo',0)",['Prueba ECS Sintética',username,username+'@test.invalid',await bcrypt.hash(password,10)])
  userId=insert.insertId
  const login=await request('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});assert.equal(login.response.status,200);token=login.body.token;assert.ok(token)
  // This application uses bearer JWT, not authentication cookies.
  assert.equal(login.response.headers.get('set-cookie'),null)
  const headers={Authorization:'Bearer '+token,Cookie:'stage6_synthetic=1'}
  const me=await request('/api/auth/me',{headers});assert.equal(me.response.status,200);assert.equal(me.body.user.id,userId);assert.match(me.response.headers.get('cache-control'),/no-store/)
  assert.equal((await request('/api/auth/me')).response.status,401,'authenticated response must not be cached')
  assert.equal((await request('/api/auth/me',{headers:{Authorization:'Bearer '+token.slice(0,-5)+'xxxxx'}})).response.status,401)
  for(const name of ['nodes','summary','activity']) assert.equal((await request('/api/fog/v1/monitoring/'+name,{headers})).response.status,200)
  const allowed=await request('/api/health',{headers:{Origin:origin}});assert.equal(allowed.response.headers.get('access-control-allow-origin'),origin)
  assert.equal((await request('/api/health',{headers:{Origin:'https://untrusted.invalid'}})).response.headers.get('access-control-allow-origin'),null)
  const preflight=await fetch(origin+'/api/auth/me',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization'}});assert.equal(preflight.status,204)
  const catalog=await request('/api/cargos',{headers});const first=catalog.body.data?.[0];const cargo=typeof first==='string'?first:(first?.nombre || first?.cargo)
  assert.ok(cargo)
  const employee=await request('/api/employees',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({dni:String(randomInt(99000000,99999999)),nombres:'Prueba ECS',apellidos:'Sintética',cargo,fecha_ingreso:'2026-12-01',tipo_pago:'POR_HORAS',tarifa_inicial:10,frecuencia_pago:'MENSUAL'})});assert.equal(employee.response.status,201);workerId=employee.body.data.id
  const read=await request('/api/employees/'+workerId,{headers});assert.equal(read.response.status,200);assert.equal(read.body.data.nombres,'Prueba ECS')
  console.log('PASS HTTPS, production HTML/static assets, health/readiness, TLS MySQL, synthetic login/JWT, no auth cookies, cookie-bearing request, CORS/preflight, authenticated cache isolation, worker API and Monitoring Dashboard APIs')
} finally {
  if(workerId && token) {const deletion=await request('/api/employees/'+workerId,{method:'DELETE',headers:{Authorization:'Bearer '+token}});assert.equal(deletion.response.status,200)}
  if(userId) await connection.execute('DELETE FROM usuarios WHERE id=? AND username=?',[userId,username])
  await connection.end()
  console.log('Synthetic fixtures cleaned; audit trail retained')
}
