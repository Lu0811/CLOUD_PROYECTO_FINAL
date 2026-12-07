// One-time initialization from the ignored local backend/.env. No values printed.
import { execFileSync } from 'node:child_process'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
const require = createRequire(new URL('../../backend/package.json', import.meta.url))
const { parse } = require('dotenv')
const tf = new URL('../../infrastructure/terraform', import.meta.url).pathname
let stage = 'terraform outputs'
try {
  const outputs = JSON.parse(execFileSync('terraform', ['-chdir=' + tf, 'output', '-json'], { encoding: 'utf8' }))
  const arn = outputs.backend_secret_arn.value
  const args = ['--region', 'us-east-1', 'secretsmanager']
  stage = 'describe secret'
  const metadata = JSON.parse(execFileSync('aws', [...args, 'describe-secret', '--secret-id', arn], { encoding: 'utf8' }))
  if (Object.values(metadata.VersionIdsToStages || {}).some(stages => stages.includes('AWSCURRENT'))) {
    throw new Error('Secret already initialized; rotation must be explicit')
  }
  stage = 'local configuration'
  const local = parse(readFileSync(new URL('../../backend/.env', import.meta.url)))
  const url = new URL(local.DATABASE_URL)
  if (decodeURIComponent(url.username) !== 'rrhh_app' || !url.password ||
      url.hostname !== outputs.rds_address.value || url.pathname !== '/sistema_rrhh' ||
      url.searchParams.get('ssl') !== 'true') throw new Error('Unexpected local database configuration')
  const request = { SecretId: arn, SecretString: JSON.stringify({
    DATABASE_URL: url.href, JWT_SECRET: randomBytes(48).toString('base64url')
  }) }
  stage = 'store secret'
  const temporary = mkdtempSync(join(tmpdir(), 'hr-secret-'))
  try {
    const file = join(temporary, 'request.json')
    writeFileSync(file, JSON.stringify(request), { mode: 0o600 })
    execFileSync('aws', [...args, 'put-secret-value', '--cli-input-json', 'file://' + file], {
      stdio: ['ignore', 'pipe', 'pipe']
    })
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
  console.log('Application secret initialized securely; generated a dedicated cloud JWT key.')
} catch (error) {
  console.error('Stage:', stage, 'error type:', error.name, 'status:', error.status ?? error.code ?? 'validation')
  console.error('Secret initialization cancelled. Check AWS access, existing version and local rrhh_app TLS configuration.')
  process.exit(1)
}
