import { query } from '../config/db.js'
import { httpError } from './httpError.js'
import { formatDmy, toIso } from './payPeriods.js'

/**
 * Impide modificar datos (asistencias, horas extra, trabajos extra, descuentos,
 * tarifas del día) de una fecha que ya está dentro de un período PAGADO.
 * Funciona igual para pagos semanales y mensuales.
 */
export async function assertPeriodNotPaid(trabajador_id, fecha) {
  const iso = toIso(fecha)
  if (!trabajador_id || !iso) return

  const rows = await query(
    `SELECT periodo_inicio, periodo_fin, DATE_FORMAT(fecha_pago, '%d/%m/%Y') AS fecha_pago
     FROM pagos
     WHERE trabajador_id = ? AND estado = 'PAGADO' AND periodo_inicio <= ? AND periodo_fin >= ?
     LIMIT 1`,
    [trabajador_id, iso, iso]
  )
  if (rows.length > 0) {
    const p = rows[0]
    throw httpError(
      409,
      `El ${formatDmy(iso)} pertenece a un período ya pagado (${formatDmy(toIso(p.periodo_inicio))} – ${formatDmy(toIso(p.periodo_fin))}${p.fecha_pago ? `, pagado el ${p.fecha_pago}` : ''}). No se permite modificar asistencias, tarifas, horas extra ni descuentos de un período pagado.`,
      'PERIOD_LOCKED'
    )
  }
}
