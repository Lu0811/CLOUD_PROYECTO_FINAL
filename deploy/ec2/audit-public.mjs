// Run from EC2 with runtime.env exported, as hr-project. Prints aggregate results only.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire('/opt/hr-project/current/backend/package.json')
const mysql = require('mysql2/promise')
const bcrypt = require('bcryptjs')
const secret = JSON.parse(execFileSync('/usr/bin/aws', [
  'secretsmanager', 'get-secret-value', '--region', process.env.AWS_REGION,
  '--secret-id', process.env.BACKEND_SECRET_ARN, '--query', 'SecretString', '--output', 'text'
], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
const u = new URL(secret.DATABASE_URL)
const c = await mysql.createConnection({ host: u.hostname, user: decodeURIComponent(u.username),
  password: decodeURIComponent(u.password), database: u.pathname.slice(1),
  ssl: { ca: readFileSync('/opt/hr-project/certs/rds-bundle.pem'), rejectUnauthorized: true, verifyIdentity: true } })
try {
  const [users] = await c.query("SELECT password_hash, rol FROM usuarios WHERE estado='Activo'")
  const known = ['admin', 'admin123', 'Admin123', 'admin1234', '123456', '12345678',
    'password', 'password123', 'rrhh123', 'Clave-de-prueba-123', 'rrhh_secret_jwt_key_2026_secure']
  let unsafe = 0
  for (const user of users) {
    if (!/^\$2[aby]\$/.test(user.password_hash)) { unsafe++; continue }
    for (const password of known) {
      if (await bcrypt.compare(password, user.password_hash)) { unsafe++; break }
    }
  }
  if (unsafe || !users.some(user => user.rol === 'Administrador')) throw new Error('Public security audit failed')
  console.log(JSON.stringify({ activeAccounts: users.length, knownOrInvalidPasswords: unsafe, activeAdmin: true }))
} finally { await c.end() }
