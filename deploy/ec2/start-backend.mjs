import { execFileSync } from 'node:child_process'

// Fetch into memory: values never enter argv, files, Terraform, or stdout.
try {
  const result = execFileSync('/usr/bin/aws', [
    'secretsmanager', 'get-secret-value', '--region', process.env.AWS_REGION,
    '--secret-id', process.env.BACKEND_SECRET_ARN, '--query', 'SecretString', '--output', 'text'
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const secret = JSON.parse(result)
  const url = new URL(secret.DATABASE_URL)
  if (url.protocol !== 'mysql:' || decodeURIComponent(url.username) !== 'rrhh_app' ||
      url.hostname !== process.env.RDS_HOST || url.pathname !== '/sistema_rrhh' ||
      url.searchParams.get('ssl') !== 'true' || !url.password ||
      typeof secret.JWT_SECRET !== 'string' || secret.JWT_SECRET.length < 32) {
    throw new Error('Invalid runtime secret')
  }
  if (process.env.FOG_INGESTION_ENABLED === 'true' || process.env.FOG_MONITORING_ENABLED === 'true') {
    if (!Array.isArray(secret.FOG_NODE_AUTH)) throw new Error('Missing Fog node registry')
    process.env.FOG_INGESTION_NODE_AUTH_JSON = JSON.stringify(secret.FOG_NODE_AUTH)
  }
  Object.assign(process.env, {
    DATABASE_URL: secret.DATABASE_URL, JWT_SECRET: secret.JWT_SECRET,
    NODE_ENV: 'production', DEPLOY_MODE: 'cloud', HOST: '127.0.0.1', PORT: '3001',
    DB_SSL_CA_PATH: '/opt/hr-project/certs/rds-bundle.pem', DB_POOL_SIZE: '5',
    TRUST_PROXY: 'loopback', FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:3000,http://127.0.0.1:3000',
    TZ: 'America/Lima'
  })
} catch {
  console.error('Backend configuration unavailable or invalid; startup cancelled.')
  process.exit(1)
}
await import('../../backend/src/server.js')
