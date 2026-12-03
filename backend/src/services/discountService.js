import { query, withTransaction } from '../config/db.js'
import { assertPeriodNotPaid } from '../utils/lockPeriod.js'
import { httpError } from '../utils/httpError.js'
import { cleanConceptName } from '../utils/conceptKey.js'
import { simpleCatalog } from '../utils/simpleCatalog.js'
import { todayLocalIso } from '../utils/payPeriods.js'

/* ------------------------------------------------------------------ CATÁLOGO DE CONCEPTOS */

const conceptCatalog = simpleCatalog('catalogo_descuentos', 'concepto')
export const getDiscountCatalog = () => conceptCatalog.list()
export const createDiscountCatalogItem = data => conceptCatalog.create(data)

/* ------------------------------------------------------------------ DESCUENTOS */

export async function getAllDiscounts(filters = {}) {
  let sql = `
    SELECT 
      d.id,
      d.trabajador_id,
      CONCAT(t.nombres, ' ', t.apellidos) AS workerName,
      d.concepto,
      d.monto,
      COALESCE(d.monto_amortizado, 0.00) AS monto_amortizado,
      COALESCE(d.saldo_pendiente, d.monto) AS saldo_pendiente,
      DATE_FORMAT(d.fecha, '%d/%m/%Y') AS dateFormatted,
      d.fecha,
      d.observacion,
      d.estado
    FROM descuentos d
    JOIN trabajadores t ON d.trabajador_id = t.id
    WHERE 1=1
  `
  const params = []

  if (filters.trabajador_id) {
    sql += ` AND d.trabajador_id = ?`
    params.push(filters.trabajador_id)
  }

  if (filters.mes && filters.anio) {
    sql += ` AND MONTH(d.fecha) = ? AND YEAR(d.fecha) = ?`
    params.push(filters.mes, filters.anio)
  }

  sql += ` ORDER BY d.fecha DESC`

  const rows = await query(sql, params)

  return rows.map(r => ({
    id: String(r.id),
    workerId: String(r.trabajador_id),
    worker: r.workerName,
    concept: r.concepto,
    amount: `S/ ${Number(r.monto).toFixed(2)}`,
    rawAmount: Number(r.monto),
    amortized: `S/ ${Number(r.monto_amortizado).toFixed(2)}`,
    rawAmortized: Number(r.monto_amortizado),
    pendingBalance: `S/ ${Number(r.saldo_pendiente).toFixed(2)}`,
    rawPendingBalance: Number(r.saldo_pendiente),
    date: r.dateFormatted,
    rawDate: r.fecha,
    status: r.estado,
    observation: r.observacion || ''
  }))
}

export async function registerDiscount({ trabajador_id, concepto, monto, fecha, observacion }) {
  const targetDate = fecha || todayLocalIso()
  await assertPeriodNotPaid(trabajador_id, targetDate)

  const numMonto = Number(monto)
  const conceptoLimpio = cleanConceptName(concepto)
  if (conceptoLimpio.length < 2) throw httpError(400, 'Indica el concepto del descuento', 'CONCEPT_REQUIRED')
  if (!Number.isFinite(numMonto) || numMonto <= 0) throw httpError(400, 'El monto del descuento debe ser mayor que 0', 'INVALID_AMOUNT')
  // Un concepto nuevo usado aquí también queda en el catálogo para la próxima vez.
  await conceptCatalog.remember(conceptoLimpio)
  const result = await query(
    `INSERT INTO descuentos 
      (trabajador_id, concepto, monto, monto_amortizado, saldo_pendiente, fecha, observacion, estado) 
     VALUES (?, ?, ?, 0.00, ?, ?, ?, 'APLICADO')`,
    [trabajador_id, conceptoLimpio, numMonto, numMonto, targetDate, observacion || null]
  )

  return { id: result.insertId }
}

/**
 * Pago en efectivo de una deuda (el trabajador devuelve dinero fuera de la planilla).
 * Es un hecho de hoy: no modifica ningún período pagado, por eso no se bloquea por la
 * fecha de la deuda (una deuda arrastrada de un mes cerrado también se puede pagar).
 */
export async function amortizeDiscount(id, montoAmortizar, user = {}) {
  const monto = Number(montoAmortizar)
  if (montoAmortizar === null || montoAmortizar === '' || !Number.isFinite(monto) || monto <= 0 || Math.round(monto * 100) / 100 !== monto) {
    throw httpError(400, 'El monto a pagar debe ser mayor que 0 y con hasta 2 decimales', 'INVALID_AMOUNT')
  }
  return withTransaction(async q => {
    const [current] = await q('SELECT id, monto, monto_amortizado, saldo_pendiente, estado FROM descuentos WHERE id = ? FOR UPDATE', [id])
    if (!current) throw httpError(404, 'Descuento no encontrado', 'NOT_FOUND')
    if (current.estado === 'ANULADO') throw httpError(409, 'Este descuento está anulado', 'DISCOUNT_ANNULLED')
    const saldo = Number(current.saldo_pendiente)
    if (current.estado === 'PAGADO' || saldo <= 0) throw httpError(409, 'Este descuento ya está pagado por completo', 'ALREADY_PAID')
    if (monto > saldo) throw httpError(400, `El monto no puede superar el saldo pendiente (S/ ${saldo.toFixed(2)})`, 'AMOUNT_TOO_HIGH')

    const newAmortizado = Math.round((Number(current.monto_amortizado || 0) + monto) * 100) / 100
    const newSaldo = Math.round((saldo - monto) * 100) / 100
    const newEstado = newSaldo <= 0 ? 'PAGADO' : 'APLICADO'
    await q('UPDATE descuentos SET monto_amortizado = ?, saldo_pendiente = ?, estado = ? WHERE id = ?', [newAmortizado, newSaldo, newEstado, id])
    await q(
      `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
       VALUES ('descuentos', ?, 'Pago en efectivo de descuento', ?, ?, ?)`,
      [id, `Saldo S/ ${saldo.toFixed(2)}`, `Pagó S/ ${monto.toFixed(2)} · saldo S/ ${newSaldo.toFixed(2)}`, user.nombre || 'Sistema']
    )
    return { ok: true, id, monto_amortizado: newAmortizado, saldo_pendiente: newSaldo, estado: newEstado }
  })
}

/**
 * Anula un descuento: perdona lo que falta pagar. Lo ya cobrado en pagos confirmados
 * no cambia (queda en esos pagos). Es el único cambio de estado manual permitido.
 */
export async function updateDiscountStatus(id, estado, user = {}) {
  if (estado !== 'ANULADO') {
    throw httpError(400, 'Solo se puede anular un descuento. Los cobros se registran al pagar o con "Amortizar".', 'INVALID_STATUS')
  }
  const [row] = await query('SELECT id, estado, saldo_pendiente, monto_amortizado FROM descuentos WHERE id = ?', [id])
  if (!row) throw httpError(404, 'Descuento no encontrado', 'NOT_FOUND')
  if (row.estado === 'ANULADO') return { ok: true, id, estado }
  if (row.estado === 'PAGADO' || Number(row.saldo_pendiente) <= 0) {
    throw httpError(409, 'Este descuento ya se pagó completo: no hay saldo que anular', 'ALREADY_PAID')
  }
  await query("UPDATE descuentos SET estado = 'ANULADO' WHERE id = ?", [id])
  await query(
    `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
     VALUES ('descuentos', ?, 'Anulación de descuento', ?, 'ANULADO', ?)`,
    [id, `${row.estado} · saldo S/ ${Number(row.saldo_pendiente).toFixed(2)}`, user.nombre || 'Sistema']
  )
  return { ok: true, id, estado }
}
