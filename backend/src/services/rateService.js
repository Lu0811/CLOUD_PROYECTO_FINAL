import { query } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { formatDmy, toIso, weekdayCode, WEEKDAY_LABELS, todayLocalIso } from '../utils/payPeriods.js'
import { getRateRows, rateForDate } from './rateScheduleService.js'

export async function getAllRates() {
  const rows = await query(`
    SELECT 
      t.id,
      t.perfil_id,
      p.nombre AS perfil_nombre,
      t.trabajador_id,
      CONCAT(tr.nombres, ' ', tr.apellidos) AS trabajador_nombre,
      t.dias_aplicables,
      t.tarifa_por_hora,
      DATE_FORMAT(t.fecha_inicio, '%d/%m/%Y') AS fecha_inicio_formato,
      t.fecha_inicio,
      CASE 
        WHEN t.fecha_fin IS NULL THEN 'Vigente'
        ELSE DATE_FORMAT(t.fecha_fin, '%d/%m/%Y')
      END AS fecha_fin_formato,
      t.fecha_fin,
      t.estado
    FROM tarifas t
    LEFT JOIN perfiles_tarifarios p ON t.perfil_id = p.id
    LEFT JOIN trabajadores tr ON t.trabajador_id = tr.id
    ORDER BY t.estado ASC, t.fecha_inicio DESC
  `)

  return rows.map(r => ({
    id: String(r.id),
    profile: r.perfil_nombre || 'Individual',
    worker: r.trabajador_nombre || 'General por perfil',
    days: r.dias_aplicables,
    rate: `S/ ${Number(r.tarifa_por_hora).toFixed(2)}`,
    rawRate: Number(r.tarifa_por_hora),
    from: r.fecha_inicio_formato,
    to: r.fecha_fin_formato,
    status: r.estado
  }))
}

export async function getProfiles() {
  return await query('SELECT * FROM perfiles_tarifarios ORDER BY id ASC')
}

/**
 * Tarifa por hora del trabajador para una fecha, según el grupo de días vigente.
 * Si no hay tarifa configurada se informa el error; nunca se usa un monto de respaldo.
 */
export async function getApplicableRate(trabajador_id, fechaStr) {
  const rate = rateForDate(await getRateRows(trabajador_id), toIso(fechaStr))
  if (!rate) {
    throw httpError(
      409,
      `El trabajador no tiene tarifa por hora para el ${WEEKDAY_LABELS[weekdayCode(toIso(fechaStr))].toLowerCase()} ${formatDmy(toIso(fechaStr))}. Configúrala o indica la tarifa manualmente.`,
      'NO_RATE'
    )
  }
  return rate.tarifa
}

export async function createRate({ perfil_id, trabajador_id, dias_aplicables, tarifa_por_hora, fecha_inicio }) {
  const result = await query(
    `INSERT INTO tarifas (perfil_id, trabajador_id, dias_aplicables, tarifa_por_hora, fecha_inicio, fecha_fin, estado) 
     VALUES (?, ?, ?, ?, ?, NULL, 'Activo')`,
    [perfil_id || null, trabajador_id || null, dias_aplicables || 'Lunes - Viernes', Number(tarifa_por_hora), fecha_inicio || todayLocalIso()]
  )
  return { id: result.insertId }
}
