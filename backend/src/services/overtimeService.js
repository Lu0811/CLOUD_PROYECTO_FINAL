import { query } from '../config/db.js'
import { getApplicableRate } from './rateService.js'
import { assertPeriodNotPaid } from '../utils/lockPeriod.js'
import { todayLocalIso } from '../utils/payPeriods.js'

function minutesToTimeString(min) {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`
}

export async function getAllOvertime(filters = {}) {
  let sql = `
    SELECT 
      o.id,
      o.trabajador_id,
      CONCAT(t.nombres, ' ', t.apellidos) AS workerName,
      DATE_FORMAT(o.fecha, '%d/%m/%Y') AS dateFormatted,
      o.fecha,
      o.minutos,
      o.tarifa_aplicada,
      o.monto,
      o.estado,
      o.observacion
    FROM horas_extras o
    JOIN trabajadores t ON o.trabajador_id = t.id
    WHERE 1=1
  `
  const params = []

  if (filters.trabajador_id) {
    sql += ` AND o.trabajador_id = ?`
    params.push(filters.trabajador_id)
  }

  if (filters.estado) {
    sql += ` AND o.estado = ?`
    params.push(filters.estado)
  }

  sql += ` ORDER BY o.fecha DESC`

  const rows = await query(sql, params)

  return rows.map(r => ({
    id: String(r.id),
    workerId: String(r.trabajador_id),
    date: r.dateFormatted,
    rawDate: r.fecha,
    worker: r.workerName,
    minutes: minutesToTimeString(r.minutos),
    rawMinutes: r.minutos,
    rate: `S/ ${Number(r.tarifa_aplicada).toFixed(2)}`,
    rawRate: Number(r.tarifa_aplicada),
    amount: `S/ ${Number(r.monto).toFixed(2)}`,
    rawAmount: Number(r.monto),
    status: r.estado,
    observation: r.observacion || ''
  }))
}

export async function registerOvertime({ trabajador_id, fecha, minutos, observacion, tarifa_aplicada }) {
  const numMinutes = parseInt(minutos, 10) || 60
  const dateStr = fecha || todayLocalIso()
  await assertPeriodNotPaid(trabajador_id, dateStr)

  // El backend calcula la tarifa aplicable si no se especifica
  let rate = tarifa_aplicada ? Number(tarifa_aplicada) : null
  if (!rate) {
    const baseRate = await getApplicableRate(trabajador_id, dateStr)
    // En horas extras la tarifa es un recargo sobre la tarifa base o según política
    rate = Number((baseRate * 1.5).toFixed(2))
  }

  // El backend calcula el monto exacto: (minutos / 60) * tarifa_aplicada
  const monto = Number(((numMinutes / 60) * rate).toFixed(2))

  const result = await query(
    `INSERT INTO horas_extras 
      (trabajador_id, fecha, minutos, tarifa_aplicada, monto, estado, observacion) 
     VALUES (?, ?, ?, ?, ?, 'PENDIENTE', ?)`,
    [trabajador_id, dateStr, numMinutes, rate, monto, observacion || 'Hora extra registrada para revisión']
  )

  return { id: result.insertId, monto, rate, numMinutes }
}

export async function updateOvertimeStatus(id, estado) {
  const overtime = await query('SELECT * FROM horas_extras WHERE id = ?', [id])
  if (overtime.length > 0) {
    await assertPeriodNotPaid(overtime[0].trabajador_id, overtime[0].fecha)
  }
  await query('UPDATE horas_extras SET estado = ? WHERE id = ?', [estado, id])

  // Si se aprueba, registrar el saldo a favor en control de tiempo
  if (estado === 'APROBADA') {
    const overtime = await query('SELECT * FROM horas_extras WHERE id = ?', [id])
    if (overtime.length > 0) {
      const o = overtime[0]
      const lastBalanceRows = await query(
        'SELECT saldo_resultante FROM control_tiempo WHERE trabajador_id = ? ORDER BY id DESC LIMIT 1',
        [o.trabajador_id]
      )
      const prevBalance = lastBalanceRows.length > 0 ? lastBalanceRows[0].saldo_resultante : 0
      const newBalance = prevBalance + o.minutos

      await query(
        `INSERT INTO control_tiempo (trabajador_id, fecha, tipo_movimiento, minutos, saldo_resultante, descripcion) 
         VALUES (?, ?, 'HORA_EXTRA', ?, ?, ?)`,
        [o.trabajador_id, o.fecha, o.minutos, newBalance, `Hora extra aprobada (${o.minutos} min)`]
      )
    }
  }

  return { ok: true, id, estado }
}
