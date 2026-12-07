import pool from '../config/db.js'
import { createMysqlFailureLimiter } from './mysqlFailureLimiter.js'

/**
 * Limitador de intentos fallidos en memoria (sin dependencias externas).
 * Suficiente para una sola instancia del backend; con varias instancias
 * debe reemplazarse por un almacén compartido (p. ej. Redis).
 */
export function createFailureLimiter({ maxFailures = 5, windowMs = 15 * 60 * 1000 } = {}) {
  const attempts = new Map()

  function prune(now) {
    for (const [key, entry] of attempts) {
      if (entry.resetAt <= now) attempts.delete(key)
    }
  }

  return {
    isBlocked(key) {
      const now = Date.now()
      const entry = attempts.get(key)
      if (!entry) return false
      if (entry.resetAt <= now) {
        attempts.delete(key)
        return false
      }
      return entry.count >= maxFailures
    },
    retryAfterSeconds(key) {
      const entry = attempts.get(key)
      return entry ? Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000)) : 0
    },
    registerFailure(key) {
      const now = Date.now()
      if (attempts.size > 10000) prune(now)
      const entry = attempts.get(key)
      if (!entry || entry.resetAt <= now) {
        attempts.set(key, { count: 1, resetAt: now + windowMs })
      } else {
        entry.count += 1
      }
    },
    reset(key) {
      attempts.delete(key)
    },
    clear() {
      attempts.clear()
    }
  }
}

export const loginLimiter = process.env.DEPLOY_MODE === 'cloud'
  ? createMysqlFailureLimiter(pool) : createFailureLimiter()
