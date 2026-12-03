import { query } from '../config/db.js'
import { httpError } from '../utils/httpError.js'

// Datos de la empresa que salen en el encabezado de boletas, constancias y
// recibos. Una sola fila (id = 1). Solo el administrador los modifica.

const DEFAULT = { razonSocial: 'MI EMPRESA', nombreComercial: 'MI EMPRESA', ruc: '', direccion: '', telefono: '' }

const clean = v => String(v ?? '').replace(/\s+/g, ' ').trim()

function toDto(row) {
  if (!row) return { ...DEFAULT, actualizadoPor: null, actualizadoAt: null }
  return {
    razonSocial: row.razon_social,
    nombreComercial: row.nombre_comercial || '',
    ruc: row.ruc || '',
    direccion: row.direccion || '',
    telefono: row.telefono || '',
    actualizadoPor: row.actualizado_por || null,
    actualizadoAt: row.actualizado_at ? new Date(row.actualizado_at).toISOString() : null
  }
}

export async function getCompany() {
  const [row] = await query('SELECT * FROM empresa WHERE id = 1')
  return toDto(row)
}

export async function updateCompany(data = {}, user = {}) {
  const razonSocial = clean(data.razonSocial)
  const nombreComercial = clean(data.nombreComercial)
  const ruc = clean(data.ruc).replace(/\s/g, '')
  const direccion = clean(data.direccion)
  const telefono = clean(data.telefono)

  if (razonSocial.length < 2) throw httpError(400, 'Escribe la razón social de la empresa', 'VALIDATION_ERROR')
  if (razonSocial.length > 150) throw httpError(400, 'La razón social es muy larga (máximo 150 caracteres)', 'VALIDATION_ERROR')
  if (nombreComercial.length > 100) throw httpError(400, 'El nombre comercial es muy largo (máximo 100 caracteres)', 'VALIDATION_ERROR')
  if (ruc && !/^(10|15|17|20)\d{9}$/.test(ruc)) {
    throw httpError(400, 'El RUC debe tener 11 dígitos y empezar con 10, 15, 17 o 20', 'INVALID_RUC')
  }
  if (direccion.length > 200) throw httpError(400, 'La dirección es muy larga (máximo 200 caracteres)', 'VALIDATION_ERROR')
  if (telefono.length > 40) throw httpError(400, 'El teléfono es muy largo (máximo 40 caracteres)', 'VALIDATION_ERROR')

  const before = await getCompany()
  const actor = user.nombre || 'Administrador'
  await query(
    `INSERT INTO empresa (id, razon_social, nombre_comercial, ruc, direccion, telefono, actualizado_por)
     VALUES (1, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE razon_social = VALUES(razon_social), nombre_comercial = VALUES(nombre_comercial),
       ruc = VALUES(ruc), direccion = VALUES(direccion), telefono = VALUES(telefono), actualizado_por = VALUES(actualizado_por)`,
    [razonSocial, nombreComercial || null, ruc || null, direccion || null, telefono || null, actor]
  )
  const describe = c => [c.razonSocial, c.ruc && `RUC ${c.ruc}`, c.direccion].filter(Boolean).join(' · ')
  await query(
    `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
     VALUES ('empresa', 1, 'Datos de la empresa', ?, ?, ?)`,
    [describe(before).slice(0, 255), describe({ razonSocial, ruc, direccion }).slice(0, 255), actor]
  )
  return getCompany()
}
