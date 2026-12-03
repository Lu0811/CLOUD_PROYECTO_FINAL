import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import jwt from 'jsonwebtoken'
import { query } from '../config/db.js'
import { getConfig } from '../config/env.js'
import { STAFF_ROLES } from '../middleware/auth.js'
import { httpError } from '../utils/httpError.js'

// Hash bcrypt válido de una cadena aleatoria: se compara contra él cuando el
// usuario no existe para que el tiempo de respuesta no revele si existe.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10)
const INVALID_CREDENTIALS = 'Usuario o contraseña incorrectos'

/**
 * Verifica credenciales y devuelve la fila del usuario activo, o lanza 401.
 * Solo se acepta coincidencia exacta de usuario o correo (sin distinguir mayúsculas).
 */
export async function verifyCredentials(identifier, password) {
  if (!identifier || !password || typeof identifier !== 'string' || typeof password !== 'string') {
    throw httpError(400, 'Debes ingresar usuario y contraseña', 'MISSING_CREDENTIALS')
  }
  const cleanIdentifier = identifier.trim()
  const users = await query(
    `SELECT * FROM usuarios
     WHERE (LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?))
       AND estado = 'Activo'
     LIMIT 2`,
    [cleanIdentifier, cleanIdentifier]
  )
  // Si el identificador es ambiguo (usuario de uno y correo de otro) no se adivina.
  const user = users.length === 1 ? users[0] : null
  const hash = user?.password_hash && /^\$2[aby]\$/.test(user.password_hash) ? user.password_hash : DUMMY_HASH
  const isPasswordValid = await bcrypt.compare(password, hash)

  if (!user || !isPasswordValid || !STAFF_ROLES.includes(user.rol)) {
    throw httpError(401, INVALID_CREDENTIALS, 'INVALID_CREDENTIALS')
  }
  return user
}

export async function loginUser(identifier, password) {
  const user = await verifyCredentials(identifier, password)
  const { jwtSecret, jwtExpiresIn } = getConfig()
  // El token solo identifica al usuario; rol y estado se leen de la base en cada petición.
  const token = jwt.sign(
    { typ: 'staff', id: user.id },
    jwtSecret,
    { algorithm: 'HS256', expiresIn: jwtExpiresIn }
  )

  const initials = user.nombre
    .split(' ')
    .filter(Boolean)
    .map(w => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  const usuario = user.username || (user.rol === 'Administrador' ? 'admin' : 'rrhh')

  return {
    token,
    user: {
      id: user.id,
      nombre: user.nombre,
      username: user.username || (user.rol === 'Administrador' ? 'admin' : 'rrhh'),
      email: user.email,
      usuario,
      rol: user.rol,
      avatar: user.avatar || 'mujer_mestizo_joven_0049.webp',
      initials,
      // Contraseña temporal: debe cambiarla antes de usar el sistema.
      mustChangePassword: Boolean(user.debe_cambiar_clave)
    }
  }
}

export async function getUserById(id) {
  const users = await query('SELECT id, nombre, username, email, rol, estado, avatar, created_at FROM usuarios WHERE id = ?', [id])
  if (!users || users.length === 0) return null
  const user = users[0]
  const initials = user.nombre.split(' ').filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase()
  const usuario = user.username
  return { 
    ...user, 
    usuario,
    initials, 
    avatar: user.avatar || 'mujer_mestizo_joven_0049.webp' 
  }
}

export async function listAllUsers() {
  return await query('SELECT id, nombre, username, email, rol, estado, avatar, created_at FROM usuarios ORDER BY id ASC')
}

export async function createSystemUser({ nombre, username, email, password, rol, avatar }) {
  if (!nombre?.trim() || !username?.trim() || !email?.trim() || !password || password.length < 8) {
    const error = new Error('Nombre, usuario, correo y contraseña de al menos 8 caracteres son obligatorios')
    error.statusCode = 400
    throw error
  }
  if (rol && !STAFF_ROLES.includes(rol)) {
    throw httpError(400, 'Rol inválido', 'INVALID_ROLE')
  }
  const hash = await bcrypt.hash(password, 10)
  const result = await query(
    'INSERT INTO usuarios (nombre, username, email, password_hash, rol, estado, avatar) VALUES (?, ?, ?, ?, ?, "Activo", ?)',
    [nombre.trim(), username.trim(), email.trim(), hash, rol || 'RRHH', avatar || 'mujer_mestizo_joven_0049.webp']
  )
  return { id: result.insertId, nombre: nombre.trim(), username: username.trim(), email: email.trim(), rol: rol || 'RRHH' }
}

export async function updateUserProfile(id, { nombre, password, currentPassword, avatar }) {
  const existingUsers = await query('SELECT * FROM usuarios WHERE id = ?', [id])
  if (!existingUsers || existingUsers.length === 0) {
    throw new Error('Usuario no encontrado')
  }
  const current = existingUsers[0]

  // Validar cambio de contraseña
  if (password && password.trim()) {
    if (!currentPassword) {
      const error = new Error('La contraseña actual es obligatoria')
      error.statusCode = 400
      throw error
    }
    if (password.length < 8) {
      const error = new Error('La nueva contraseña debe tener al menos 8 caracteres')
      error.statusCode = 400
      throw error
    }
    const isCurrentValid = await bcrypt.compare(currentPassword, current.password_hash)
    if (!isCurrentValid) {
      const error = new Error('La contraseña actual ingresada es incorrecta')
      error.statusCode = 400
      throw error
    }

    if (password === currentPassword) {
      throw httpError(400, 'La nueva contraseña debe ser distinta de la actual', 'SAME_PASSWORD')
    }
    // Se guarda tal cual (sin recortar espacios): así coincide con lo que se escribe al iniciar sesión.
    const hash = await bcrypt.hash(password, 10)
    await query('UPDATE usuarios SET password_hash = ?, debe_cambiar_clave = 0 WHERE id = ?', [hash, id])
  }

  // Actualizar nombre
  if (nombre && nombre.trim()) {
    await query('UPDATE usuarios SET nombre = ? WHERE id = ?', [nombre.trim(), id])
  }

  // Actualizar avatar
  if (avatar && avatar.trim()) {
    await query('UPDATE usuarios SET avatar = ? WHERE id = ?', [avatar.trim(), id])
  }

  return await getUserById(id)
}
