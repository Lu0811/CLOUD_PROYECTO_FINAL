import { query } from '../config/db.js'
import { assertPeriodNotPaid } from '../utils/lockPeriod.js'
import { httpError } from '../utils/httpError.js'
import { conceptKey } from '../utils/conceptKey.js'
import { todayLocalIso } from '../utils/payPeriods.js'

export async function getExtraWorksCatalog() {
  return await query('SELECT * FROM catalogo_trabajos_extras WHERE estado = "Activo" ORDER BY nombre ASC, id ASC')
}

export { conceptKey }

/**
 * Agrega un concepto nuevo al catálogo de trabajos extras.
 * No permite repetir un concepto que ya existe ("duchas", "Duchas " y "DUCHAS" son el mismo).
 */
export async function createCatalogItem({ nombre, precio }) {
  const clean = String(nombre ?? '').replace(/\s+/g, ' ').trim()
  if (clean.length < 2) throw httpError(400, 'Escribe el nombre del trabajo (mínimo 2 letras)', 'CATALOG_NAME_REQUIRED')
  if (clean.length > 100) throw httpError(400, 'El nombre es muy largo (máximo 100 caracteres)', 'CATALOG_NAME_TOO_LONG')
  const price = Number(precio)
  if (!Number.isFinite(price) || price <= 0) throw httpError(400, 'Indica un monto de referencia mayor que 0', 'CATALOG_PRICE_REQUIRED')
  if (Math.round(price * 100) / 100 !== price) throw httpError(400, 'El monto admite como máximo 2 decimales', 'CATALOG_PRICE_INVALID')

  const key = conceptKey(clean)
  const existing = (await query('SELECT id, nombre, precio_actual, estado FROM catalogo_trabajos_extras'))
    .find(c => conceptKey(c.nombre) === key)
  if (existing) {
    if (existing.estado === 'Activo') {
      throw httpError(409, `El concepto "${existing.nombre}" ya existe: elígelo de la lista.`, 'CATALOG_DUPLICATE', { id: existing.id, nombre: existing.nombre })
    }
    // Existía pero estaba desactivado: se reactiva en vez de crear un duplicado.
    await query('UPDATE catalogo_trabajos_extras SET estado = "Activo", precio_actual = ? WHERE id = ?', [price, existing.id])
    return { id: existing.id, nombre: existing.nombre, precio_actual: price, estado: 'Activo' }
  }

  const result = await query(
    'INSERT INTO catalogo_trabajos_extras (nombre, precio_actual, estado) VALUES (?, ?, "Activo")',
    [clean, price]
  )
  return { id: result.insertId, nombre: clean, precio_actual: price, estado: 'Activo' }
}

export async function getAllExtraWorks(filters = {}) {
  let sql = `
    SELECT 
      r.id,
      r.trabajador_id,
      CONCAT(t.nombres, ' ', t.apellidos) AS workerName,
      r.trabajo_id,
      c.nombre AS workName,
      DATE_FORMAT(r.fecha, '%d/%m/%Y') AS dateFormatted,
      r.fecha,
      r.precio_aplicado,
      r.observacion,
      r.estado
    FROM registro_trabajos_extras r
    JOIN trabajadores t ON r.trabajador_id = t.id
    JOIN catalogo_trabajos_extras c ON r.trabajo_id = c.id
    WHERE 1=1
  `
  const params = []

  if (filters.trabajador_id) {
    sql += ` AND r.trabajador_id = ?`
    params.push(filters.trabajador_id)
  }

  if (filters.mes && filters.mes !== 'ALL' && filters.mes !== 'all' && filters.mes !== '0' && filters.mes !== 0 && filters.anio) {
    sql += ` AND MONTH(r.fecha) = ? AND YEAR(r.fecha) = ?`
    params.push(filters.mes, filters.anio)
  }

  sql += ` ORDER BY r.fecha DESC`

  const rows = await query(sql, params)

  return rows.map(r => ({
    id: String(r.id),
    workerId: String(r.trabajador_id),
    date: r.dateFormatted,
    rawDate: r.fecha,
    worker: r.workerName,
    work: r.workName,
    price: `S/ ${Number(r.precio_aplicado).toFixed(2)}`,
    rawPrice: Number(r.precio_aplicado),
    status: r.estado,
    observation: r.observacion || ''
  }))
}

export async function registerExtraWork({ trabajador_id, trabajo_id, fecha, observacion, precio_aplicado }) {
  const targetDate = fecha || todayLocalIso()
  await assertPeriodNotPaid(trabajador_id, targetDate)

  let precio = precio_aplicado ? Number(precio_aplicado) : null

  // Si no se pasó precio, obtener el precio del catálogo vigente
  if (!precio) {
    const catalogItem = await query('SELECT precio_actual FROM catalogo_trabajos_extras WHERE id = ?', [trabajo_id])
    if (catalogItem.length > 0) {
      precio = Number(catalogItem[0].precio_actual)
    } else {
      precio = 95.00
    }
  }

  const result = await query(
    `INSERT INTO registro_trabajos_extras 
      (trabajador_id, trabajo_id, fecha, precio_aplicado, observacion, estado) 
     VALUES (?, ?, ?, ?, ?, 'Registrado')`,
    [trabajador_id, trabajo_id, targetDate, precio, observacion || null]
  )

  return { id: result.insertId, precio }
}

export async function updateExtraWorkStatus(id, estado) {
  const rows = await query('SELECT trabajador_id, fecha FROM registro_trabajos_extras WHERE id = ?', [id])
  if (rows.length > 0) {
    await assertPeriodNotPaid(rows[0].trabajador_id, rows[0].fecha)
  }
  await query('UPDATE registro_trabajos_extras SET estado = ? WHERE id = ?', [estado, id])
  return { ok: true, id, estado }
}
