import pool, { query } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { toIso } from '../utils/payPeriods.js'

function minutesToTimeString(totalMinutes) {
  const isNegative = totalMinutes < 0
  const absMin = Math.abs(totalMinutes)
  const h = Math.floor(absMin / 60)
  const m = absMin % 60
  return `${isNegative ? '-' : ''}${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`
}

/**
 * Pagos registrados cuyo período termina en el mes indicado. Solo lectura:
 * el cálculo y la confirmación están en payrollPeriodService.
 */
export async function getAllPayments(filters = {}) {
  const mes = Number(filters.mes)
  const anio = Number(filters.anio)
  if (!Number.isInteger(mes) || mes < 1 || mes > 12 || !Number.isInteger(anio)) {
    throw httpError(400, 'Indica mes (1-12) y año', 'INVALID_PERIOD')
  }

  let sql = `
    SELECT p.id, p.trabajador_id, CONCAT(t.nombres, ' ', t.apellidos) AS workerName, t.cargo,
           p.frecuencia, p.periodo_inicio, p.periodo_fin, p.horas_trabajadas_minutos, p.pago_base, p.horas_extras,
           p.trabajos_extras, p.descuentos, p.total, p.estado,
           DATE_FORMAT(p.fecha_pago, '%d/%m/%Y %H:%i:%s') AS paymentDateFormatted, p.pagado_por_nombre
    FROM pagos p
    JOIN trabajadores t ON p.trabajador_id = t.id
    WHERE p.mes = ? AND p.anio = ? AND p.estado = ?
  `
  // Por defecto solo pagos confirmados: los "CALCULADO" antiguos no son pagos reales
  // (algunos se generaron con montos de respaldo).
  const params = [mes, anio, filters.estado || 'PAGADO']
  sql += ' ORDER BY workerName ASC, p.periodo_inicio ASC'

  const rows = await query(sql, params)
  return rows.map(r => ({
    id: String(r.id),
    workerId: String(r.trabajador_id),
    worker: r.workerName,
    role: r.cargo,
    frequency: r.frecuencia,
    periodStart: toIso(r.periodo_inicio),
    periodEnd: toIso(r.periodo_fin),
    hours: minutesToTimeString(r.horas_trabajadas_minutos),
    rawMinutes: r.horas_trabajadas_minutos,
    base: `S/ ${Number(r.pago_base).toFixed(2)}`,
    rawBase: Number(r.pago_base),
    overtime: `S/ ${Number(r.horas_extras).toFixed(2)}`,
    rawOvertime: Number(r.horas_extras),
    extras: `S/ ${Number(r.trabajos_extras).toFixed(2)}`,
    rawExtras: Number(r.trabajos_extras),
    discounts: `S/ ${Number(r.descuentos).toFixed(2)}`,
    rawDiscounts: Number(r.descuentos),
    total: `S/ ${Number(r.total).toFixed(2)}`,
    rawTotal: Number(r.total),
    status: r.estado,
    paymentDate: r.paymentDateFormatted,
    paidBy: r.pagado_por_nombre,
    isLocked: r.estado === 'PAGADO'
  }))
}

/**
 * Cambia el estado de un pago NO confirmado (p. ej. anular un cálculo antiguo).
 * Para pagar se usa la confirmación de período, que valida importes y superposiciones.
 */
export async function updatePaymentStatus(id, { estado, observacion }, user = {}) {
  if (!['PENDIENTE', 'CALCULADO', 'ANULADO', 'PAGADO'].includes(estado)) {
    throw httpError(400, 'Estado de pago inválido', 'INVALID_STATUS')
  }
  if (estado === 'PAGADO') {
    throw httpError(400, 'Para pagar un período usa "Confirmar pago" en Resumen de pagos', 'USE_PERIOD_CONFIRMATION')
  }
  const rows = await query('SELECT * FROM pagos WHERE id = ? LIMIT 1', [id])
  if (rows.length === 0) throw httpError(404, 'Pago no encontrado', 'NOT_FOUND')
  const payment = rows[0]
  if (payment.anulado) {
    throw httpError(409, 'Un pago anulado no se puede reactivar: vuelve a generar el pago del período.', 'ALREADY_ANNULLED')
  }
  if (payment.estado === 'PAGADO') {
    throw httpError(409, 'Un pago confirmado no puede editarse ni cambiar de estado', 'PERIOD_LOCKED')
  }

  const userName = user.nombre || 'Usuario del sistema'
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    await connection.query('UPDATE pagos SET estado = ? WHERE id = ?', [estado, id])
    await connection.query(
      `INSERT INTO historial_pagos
        (pago_id, trabajador_id, mes, anio, estado_anterior, estado_nuevo, monto, usuario_id, usuario_nombre, observacion)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [payment.id, payment.trabajador_id, payment.mes, payment.anio, payment.estado, estado, payment.total, user.id || null, userName, observacion || null]
    )
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
  return { ok: true, id: String(id), estado }
}

export async function getPaymentHistory(filters = {}) {
  let sql = `SELECT h.id, h.pago_id, h.trabajador_id, CONCAT(t.nombres, ' ', t.apellidos) trabajador,
                    h.mes, h.anio, p.frecuencia, p.periodo_inicio, p.periodo_fin, h.estado_anterior, h.estado_nuevo,
                    h.monto, h.usuario_nombre, DATE_FORMAT(h.fecha_hora, '%d/%m/%Y %H:%i:%s') fecha_hora, h.observacion
             FROM historial_pagos h
             JOIN trabajadores t ON t.id = h.trabajador_id
             LEFT JOIN pagos p ON p.id = h.pago_id
             WHERE 1=1`
  const params = []
  if (filters.trabajador_id) { sql += ' AND h.trabajador_id = ?'; params.push(filters.trabajador_id) }
  if (filters.mes) { sql += ' AND h.mes = ?'; params.push(Number(filters.mes)) }
  if (filters.anio) { sql += ' AND h.anio = ?'; params.push(Number(filters.anio)) }
  sql += ' ORDER BY h.fecha_hora DESC, h.id DESC'
  const rows = await query(sql, params)
  return rows.map(r => ({ ...r, periodo_inicio: toIso(r.periodo_inicio), periodo_fin: toIso(r.periodo_fin) }))
}

