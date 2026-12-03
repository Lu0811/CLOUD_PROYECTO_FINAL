import dotenv from 'dotenv'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Única fuente de configuración: backend/.env. Las variables ya definidas en el
// entorno del proceso (p. ej. en el servidor o en las pruebas) tienen prioridad.
dotenv.config({ path: path.resolve(__dirname, '../../.env') })

const MIN_SECRET_LENGTH = 32
// Valores publicados en el código o en los ejemplos: nunca deben usarse.
const KNOWN_PUBLIC_SECRETS = new Set([
  'rrhh_secret_jwt_key_2026_secure', // legacy
  'cambia-esto-por-un-secreto-aleatorio-de-64-caracteres'
])
const DEV_DEFAULT_ORIGINS = ['http://localhost:3000', 'http://127.0.0.1:3000']

/**
 * Valida y normaliza la configuración. Lanza un error si falta algo crítico:
 * el servidor no debe arrancar con secretos ausentes o débiles.
 */
export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development'
  const isProduction = nodeEnv === 'production'
  const errors = []

  const jwtSecret = env.JWT_SECRET || ''
  if (jwtSecret.length < MIN_SECRET_LENGTH) {
    errors.push(`JWT_SECRET es obligatorio y debe tener al menos ${MIN_SECRET_LENGTH} caracteres`)
  } else if (KNOWN_PUBLIC_SECRETS.has(jwtSecret)) {
    errors.push('JWT_SECRET usa un valor público de ejemplo; genera uno aleatorio (ver backend/.env.example)')
  }

  const origins = (env.FRONTEND_URL || '')
    .split(',')
    .map(origin => origin.trim().replace(/\/$/, ''))
    .filter(Boolean)
  if (origins.length === 0 && isProduction) {
    errors.push('FRONTEND_URL es obligatorio en producción (orígenes permitidos para CORS, separados por coma)')
  }

  if (isProduction && !env.DATABASE_URL && !env.DB_PASSWORD) {
    errors.push('DATABASE_URL o DB_PASSWORD es obligatorio en producción')
  }

  if (errors.length > 0) {
    const error = new Error(`Configuración inválida:\n - ${errors.join('\n - ')}`)
    error.code = 'INVALID_CONFIG'
    throw error
  }

  return {
    nodeEnv,
    isProduction,
    port: Number(env.PORT || 3001),
    host: (env.HOST || '').trim() || null,
    jwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN || '8h',
    corsOrigins: origins.length > 0 ? origins : DEV_DEFAULT_ORIGINS
  }
}

let cached = null
export function getConfig() {
  if (!cached) cached = loadConfig()
  return cached
}
