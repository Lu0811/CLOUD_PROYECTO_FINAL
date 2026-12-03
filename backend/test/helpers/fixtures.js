import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'

export const PASSWORD = 'Clave-de-prueba-123'
export const WORKER_DNI = '70000001'

export async function seedBaseData(conn) {
  const hash = await bcrypt.hash(PASSWORD, 4)
  await conn.query(
    `INSERT INTO usuarios (id, nombre, username, email, password_hash, rol, estado) VALUES
      (1, 'Admin Prueba', 'admin_test', 'admin@test.local', ?, 'Administrador', 'Activo'),
      (2, 'RRHH Prueba', 'rrhh_test', 'rrhh@test.local', ?, 'RRHH', 'Activo'),
      (3, 'RRHH Inactivo', 'rrhh_inactivo', 'inactivo@test.local', ?, 'RRHH', 'Inactivo')`,
    [hash, hash, hash]
  )
  await conn.query(
    `INSERT INTO trabajadores (id, dni, nombres, apellidos, cargo, fecha_ingreso, tipo_pago, estado) VALUES
      (1, ?, 'Ana', 'Prueba', 'Recepción', '2026-01-01', 'POR_HORAS', 'Activo'),
      (2, '70000002', 'Beto', 'Prueba', 'Limpieza', '2026-01-01', 'POR_HORAS', 'Activo')`,
    [WORKER_DNI]
  )
}

export function staffToken(userId, secret = process.env.JWT_SECRET, extra = {}) {
  return jwt.sign({ typ: 'staff', id: userId, ...extra }, secret, { algorithm: 'HS256', expiresIn: '1h' })
}
