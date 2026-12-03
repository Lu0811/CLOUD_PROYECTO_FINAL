import jwt from 'jsonwebtoken'
import { query } from '../config/db.js'
import { getConfig } from '../config/env.js'

export const ROLES = Object.freeze({
  ADMIN: 'Administrador',
  RRHH: 'RRHH'
})
export const STAFF_ROLES = [ROLES.ADMIN, ROLES.RRHH]

// Lo único permitido mientras el usuario tiene una contraseña temporal.
const PASSWORD_CHANGE_PATHS = [['GET', '/auth/me'], ['PUT', '/auth/profile']]

function unauthorized(res, message, code = 'UNAUTHORIZED') {
  return res.status(401).json({ success: false, code, message })
}

/**
 * Autenticación del personal (Administrador / RRHH) mediante JWT.
 * El usuario se vuelve a leer de la base en cada petición: si fue desactivado
 * o cambió de rol, el token deja de servir de inmediato.
 */
export async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return unauthorized(res, 'No autorizado: inicia sesión para continuar')
  }

  let decoded
  try {
    decoded = jwt.verify(authHeader.slice(7), getConfig().jwtSecret, { algorithms: ['HS256'] })
  } catch {
    return unauthorized(res, 'Sesión inválida o expirada. Inicia sesión nuevamente.', 'INVALID_TOKEN')
  }

  if (decoded?.typ !== 'staff' || !decoded.id) {
    return unauthorized(res, 'Sesión inválida o expirada. Inicia sesión nuevamente.', 'INVALID_TOKEN')
  }

  try {
    const rows = await query(
      'SELECT id, nombre, username, email, rol, estado, debe_cambiar_clave FROM usuarios WHERE id = ? LIMIT 1',
      [decoded.id]
    )
    const user = rows[0]
    if (!user || user.estado !== 'Activo' || !STAFF_ROLES.includes(user.rol)) {
      return unauthorized(res, 'Tu usuario está inactivo o ya no tiene acceso al sistema.', 'USER_INACTIVE')
    }
    req.user = { id: user.id, nombre: user.nombre, username: user.username, email: user.email, rol: user.rol }
    // Con contraseña temporal solo puede ver su sesión y cambiarla; nada más.
    if (user.debe_cambiar_clave && !PASSWORD_CHANGE_PATHS.some(([m, p]) => req.method === m && req.path === p)) {
      return res.status(403).json({
        success: false,
        code: 'PASSWORD_CHANGE_REQUIRED',
        message: 'Debes cambiar tu contraseña temporal antes de continuar.'
      })
    }
    next()
  } catch (error) {
    next(error)
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.rol)) {
      return res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        message: 'Acceso denegado: tu rol no tiene permiso para esta operación'
      })
    }
    next()
  }
}

export const requireAdmin = requireRole(ROLES.ADMIN)
export const requireStaff = requireRole(...STAFF_ROLES)
