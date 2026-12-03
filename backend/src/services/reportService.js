import { query } from '../config/db.js'

export async function getGeneralReport(mes = 1, anio = 2026) {
  // Trabajadores activos
  const workers = await query('SELECT COUNT(*) AS total FROM trabajadores WHERE estado = "Activo"')
  const activeWorkers = workers[0]?.total || 0

  // Total horas trabajadas
  const att = await query(
    'SELECT SUM(minutos_trabajados) AS total_min FROM asistencias WHERE MONTH(fecha) = ? AND YEAR(fecha) = ?',
    [mes, anio]
  )
  const totalWorkedMinutes = att[0]?.total_min || 0
  const workedHoursStr = `${Math.floor(totalWorkedMinutes / 60).toString().padStart(2, '0')}:${(totalWorkedMinutes % 60).toString().padStart(2, '0')}`

  // Total pagos
  const payments = await query(
    'SELECT SUM(total) AS total_payments, SUM(horas_extras) AS total_overtime, SUM(trabajos_extras) AS total_extras, SUM(descuentos) AS total_discounts FROM pagos WHERE mes = ? AND anio = ? AND estado = "PAGADO"',
    [mes, anio]
  )
  const totalPayroll = Number(payments[0]?.total_payments || 0)
  const totalOvertime = Number(payments[0]?.total_overtime || 0)
  const totalExtras = Number(payments[0]?.total_extras || 0)
  const totalDiscounts = Number(payments[0]?.total_discounts || 0)

  // Reporte por trabajador
  const workerBreakdown = await query(
    `SELECT 
      CONCAT(t.nombres, ' ', t.apellidos) AS worker,
      t.cargo,
      t.tipo_pago,
      COALESCE(p.pago_base, 0) AS base,
      COALESCE(p.horas_extras, 0) AS overtime,
      COALESCE(p.trabajos_extras, 0) AS extras,
      COALESCE(p.descuentos, 0) AS discounts,
      COALESCE(p.total, 0) AS total,
      COALESCE(p.estado, 'PENDIENTE') AS status
     FROM trabajadores t
     LEFT JOIN pagos p ON t.id = p.trabajador_id AND p.mes = ? AND p.anio = ?
     WHERE t.estado = 'Activo'
     ORDER BY t.id ASC`,
    [mes, anio]
  )

  return {
    period: `${mes}/${anio}`,
    summary: {
      activeWorkers,
      workedHoursStr,
      totalPayroll: `S/ ${totalPayroll.toFixed(2)}`,
      totalOvertime: `S/ ${totalOvertime.toFixed(2)}`,
      totalExtras: `S/ ${totalExtras.toFixed(2)}`,
      totalDiscounts: `S/ ${totalDiscounts.toFixed(2)}`
    },
    workerBreakdown: workerBreakdown.map(w => ({
      ...w,
      base: `S/ ${Number(w.base).toFixed(2)}`,
      overtime: `S/ ${Number(w.overtime).toFixed(2)}`,
      extras: `S/ ${Number(w.extras).toFixed(2)}`,
      discounts: `S/ ${Number(w.discounts).toFixed(2)}`,
      total: `S/ ${Number(w.total).toFixed(2)}`
    }))
  }
}
