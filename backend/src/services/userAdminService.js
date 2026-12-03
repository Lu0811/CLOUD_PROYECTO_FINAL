import bcrypt from 'bcryptjs'
import crypto from 'node:crypto'
import { query } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { ROLES, STAFF_ROLES } from '../middleware/auth.js'

// Usuarios del sistema (quienes entran a la web: la dueña, RRHH). Los trabajadores
// en general NO son usuarios; un usuario puede vincularse a un trabajador.
// Las contraseñas temporales las crea el administrador; el usuario debe cambiarlas
// por una propia en su primer ingreso (nadie más la conoce).

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,40}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Contraseña temporal fácil de dictar: sin 0/O ni 1/l/I. */
export function temporaryPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.randomBytes(10)
  return Array.from(bytes, b => chars[b % chars.length]).join('')
}

export async function listUsers() {
  const rows = await query(
    `SELECT u.id, u.nombre, u.username, u.email, u.rol, u.estado, u.debe_cambiar_clave, u.trabajador_id,
            CONCAT(t.nombres, ' ', t.apellidos) AS trabajador, t.estado AS trabajador_estado,
            DATE_FORMAT(u.created_at, '%d/%m/%Y') AS creado
     FROM usuarios u LEFT JOIN trabajadores t ON t.id = u.trabajador_id
     ORDER BY u.estado = 'Activo' DESC, u.rol = 'Administrador' DESC, u.nombre ASC`
  )
  return rows.map(r => ({
    id: String(r.id),
    nombre: r.nombre,
    username: r.username,
    email: r.email,
    rol: r.rol,
    estado: r.estado,
    debeCambiarClave: Boolean(r.debe_cambiar_clave),
    trabajadorId: r.trabajador_id ? String(r.trabajador_id) : null,
    trabajador: r.trabajador || null,
    trabajadorEstado: r.trabajador_estado || null,
    creado: r.creado
  }))
}

/**
 * Crea un usuario. Si no se envía contraseña, se genera una temporal.
 * Devuelve la contraseña temporal UNA sola vez (no se guarda en claro).
 */
export async function createUser({ nombre, username, email, rol, trabajador_id, password, debe_cambiar_clave = true } = {}) {
  const cleanName = String(nombre ?? '').replace(/\s+/g, ' ').trim()
  const cleanUser = String(username ?? '').trim()
  const cleanEmail = String(email ?? '').trim() || null
  const role = rol || ROLES.RRHH
  if (cleanName.length < 3) throw httpError(400, 'Escribe el nombre de la persona', 'MISSING_FIELDS')
  if (!USERNAME_RE.test(cleanUser)) {
    throw httpError(400, 'El usuario debe tener de 3 a 40 caracteres: letras, números, punto, guion o guion bajo (sin espacios)', 'INVALID_USERNAME')
  }
  if (cleanEmail && !EMAIL_RE.test(cleanEmail)) throw httpError(400, 'El correo no es válido', 'INVALID_EMAIL')
  if (!STAFF_ROLES.includes(role)) throw httpError(400, 'Rol inválido', 'INVALID_ROLE')
  const temp = password ? String(password) : temporaryPassword()
  if (temp.length < 8) throw httpError(400, 'La contraseña temporal debe tener al menos 8 caracteres', 'WEAK_PASSWORD')

  const dupUser = await query('SELECT id FROM usuarios WHERE LOWER(username) = LOWER(?) OR (? IS NOT NULL AND LOWER(email) = LOWER(?)) LIMIT 1', [cleanUser, cleanEmail, cleanEmail])
  if (dupUser.length) throw httpError(409, 'Ya existe un usuario con ese nombre de usuario o correo', 'USER_DUPLICATE')

  let workerId = null
  if (trabajador_id) {
    const [worker] = await query('SELECT id, estado FROM trabajadores WHERE id = ?', [trabajador_id])
    if (!worker) throw httpError(404, 'El trabajador vinculado no existe', 'NOT_FOUND')
    if (worker.estado !== 'Activo') throw httpError(409, 'El trabajador está dado de baja: no se le puede dar acceso', 'WORKER_INACTIVE')
    const [linked] = await query('SELECT nombre FROM usuarios WHERE trabajador_id = ? LIMIT 1', [trabajador_id])
    if (linked) throw httpError(409, `Ese trabajador ya tiene el usuario de ${linked.nombre}`, 'WORKER_ALREADY_LINKED')
    workerId = worker.id
  }

  const hash = await bcrypt.hash(temp, 10)
  const result = await query(
    `INSERT INTO usuarios (nombre, username, email, password_hash, rol, trabajador_id, estado, debe_cambiar_clave)
     VALUES (?, ?, ?, ?, ?, ?, 'Activo', ?)`,
    [cleanName, cleanUser, cleanEmail, hash, role, workerId, debe_cambiar_clave ? 1 : 0]
  )
  return { id: String(result.insertId), nombre: cleanName, username: cleanUser, rol: role, temporaryPassword: temp }
}

async function activeAdminsExcept(id) {
  const [row] = await query("SELECT COUNT(*) AS n FROM usuarios WHERE rol = 'Administrador' AND estado = 'Activo' AND id <> ?", [id])
  return Number(row.n)
}

/** Activa o desactiva un usuario. No permite quedarse sin administradores ni desactivarse a sí mismo. */
export async function setUserStatus(id, estado, actor) {
  if (!['Activo', 'Inactivo'].includes(estado)) throw httpError(400, 'Estado inválido', 'INVALID_STATUS')
  const [user] = await query('SELECT id, rol, estado, trabajador_id FROM usuarios WHERE id = ?', [id])
  if (!user) throw httpError(404, 'Usuario no encontrado', 'NOT_FOUND')
  if (estado === 'Inactivo') {
    if (String(user.id) === String(actor.id)) throw httpError(409, 'No puedes desactivar tu propio usuario', 'SELF_DEACTIVATE')
    if (user.rol === ROLES.ADMIN && (await activeAdminsExcept(user.id)) === 0) {
      throw httpError(409, 'Debe quedar al menos un administrador activo', 'LAST_ADMIN')
    }
  } else if (user.trabajador_id) {
    const [worker] = await query('SELECT estado FROM trabajadores WHERE id = ?', [user.trabajador_id])
    if (worker && worker.estado !== 'Activo') {
      throw httpError(409, 'Su ficha de trabajador está dada de baja: reactívala primero en Trabajadores', 'WORKER_INACTIVE')
    }
  }
  await query('UPDATE usuarios SET estado = ? WHERE id = ?', [estado, id])
  return { id: String(id), estado }
}

/** Cambia el rol. No permite quitar el último administrador ni quitarse el rol a uno mismo. */
export async function setUserRole(id, rol, actor) {
  if (!STAFF_ROLES.includes(rol)) throw httpError(400, 'Rol inválido', 'INVALID_ROLE')
  const [user] = await query('SELECT id, rol FROM usuarios WHERE id = ?', [id])
  if (!user) throw httpError(404, 'Usuario no encontrado', 'NOT_FOUND')
  if (user.rol === ROLES.ADMIN && rol !== ROLES.ADMIN) {
    if (String(user.id) === String(actor.id)) throw httpError(409, 'No puedes quitarte el rol de administrador a ti mismo', 'SELF_DEMOTE')
    if ((await activeAdminsExcept(user.id)) === 0) throw httpError(409, 'Debe quedar al menos un administrador activo', 'LAST_ADMIN')
  }
  await query('UPDATE usuarios SET rol = ? WHERE id = ?', [rol, id])
  return { id: String(id), rol }
}

/** Genera una contraseña temporal nueva (se muestra una sola vez). */
export async function resetUserPassword(id) {
  const [user] = await query('SELECT id FROM usuarios WHERE id = ?', [id])
  if (!user) throw httpError(404, 'Usuario no encontrado', 'NOT_FOUND')
  const temp = temporaryPassword()
  await query('UPDATE usuarios SET password_hash = ?, debe_cambiar_clave = 1 WHERE id = ?', [await bcrypt.hash(temp, 10), id])
  return { id: String(id), temporaryPassword: temp }
}

/**
 * Edita un usuario: nombre completo, usuario, rol y (opcional) una contraseña nueva.
 * Si se cambia la contraseña, se puede pedir que la cambie al ingresar.
 */
export async function updateUser(id, { nombre, username, rol, password, debe_cambiar_clave } = {}, actor) {
  const [user] = await query('SELECT id, rol FROM usuarios WHERE id = ?', [id])
  if (!user) throw httpError(404, 'Usuario no encontrado', 'NOT_FOUND')
  const sets = []
  const params = []

  if (nombre !== undefined) {
    const clean = String(nombre).replace(/\s+/g, ' ').trim()
    if (clean.length < 3) throw httpError(400, 'Escribe el nombre completo', 'MISSING_FIELDS')
    sets.push('nombre = ?'); params.push(clean)
  }
  if (username !== undefined) {
    const clean = String(username).trim()
    if (!USERNAME_RE.test(clean)) {
      throw httpError(400, 'El usuario debe tener de 3 a 40 caracteres: letras, números, punto, guion o guion bajo (sin espacios)', 'INVALID_USERNAME')
    }
    const dup = await query('SELECT id FROM usuarios WHERE LOWER(username) = LOWER(?) AND id <> ? LIMIT 1', [clean, id])
    if (dup.length) throw httpError(409, 'Ya existe otro usuario con ese nombre de usuario', 'USER_DUPLICATE')
    sets.push('username = ?'); params.push(clean)
  }
  if (password) {
    if (String(password).length < 8) throw httpError(400, 'La contraseña debe tener al menos 8 caracteres', 'WEAK_PASSWORD')
    sets.push('password_hash = ?'); params.push(await bcrypt.hash(String(password), 10))
    sets.push('debe_cambiar_clave = ?'); params.push(debe_cambiar_clave ? 1 : 0)
  }
  if (rol !== undefined && rol !== user.rol) await setUserRole(id, rol, actor)

  if (sets.length) await query(`UPDATE usuarios SET ${sets.join(', ')} WHERE id = ?`, [...params, id])
  return (await listUsers()).find(u => u.id === String(id))
}

/**
 * Elimina un usuario definitivamente. El historial (pagos, anulaciones, auditoría)
 * guarda el nombre de quien hizo cada acción, así que no se pierde.
 * No permite eliminarse a sí mismo ni dejar el sistema sin administradores.
 */
export async function deleteUser(id, actor) {
  const [user] = await query('SELECT id, nombre, rol, estado FROM usuarios WHERE id = ?', [id])
  if (!user) throw httpError(404, 'Usuario no encontrado', 'NOT_FOUND')
  if (String(user.id) === String(actor.id)) throw httpError(409, 'No puedes eliminar tu propio usuario', 'SELF_DELETE')
  if (user.rol === ROLES.ADMIN && user.estado === 'Activo' && (await activeAdminsExcept(user.id)) === 0) {
    throw httpError(409, 'Debe quedar al menos un administrador activo', 'LAST_ADMIN')
  }
  await query('DELETE FROM usuarios WHERE id = ?', [id])
  await query(
    `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
     VALUES ('usuarios', ?, 'Eliminación de usuario', ?, 'Eliminado', ?)`,
    [user.id, `${user.nombre} (${user.rol})`, actor.nombre || 'Administrador']
  )
  return { id: String(id) }
}

