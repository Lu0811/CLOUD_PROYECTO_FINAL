import { query } from '../config/db.js'
import { todayLocalIso } from '../utils/payPeriods.js'

function formatMinutes(min) {
  const isNeg = min < 0
  const abs = Math.abs(min)
  return `${isNeg ? '-' : '+'}${abs} min`
}

export async function getTimeControlMovements(filters = {}) {
  let sql = `
    SELECT 
      c.id,
      c.trabajador_id,
      CONCAT(t.nombres, ' ', t.apellidos) AS workerName,
      DATE_FORMAT(c.fecha, '%d/%m/%Y') AS dateFormatted,
      c.fecha,
      c.tipo_movimiento,
      c.minutos,
      c.saldo_resultante,
      c.descripcion,
      c.created_at
    FROM control_tiempo c
    JOIN trabajadores t ON c.trabajador_id = t.id
    WHERE 1=1
  `
  const params = []

  if (filters.trabajador_id) {
    sql += ` AND c.trabajador_id = ?`
    params.push(filters.trabajador_id)
  }

  sql += ` ORDER BY c.fecha DESC, c.id DESC`

  const rows = await query(sql, params)

  return rows.map(r => {
    let movLabel = 'Tiempo pendiente'
    if (r.tipo_movimiento === 'RECUPERACION') movLabel = 'Tiempo recuperado'
    else if (r.tipo_movimiento === 'HORA_EXTRA') movLabel = 'Hora extra'
    else if (r.tipo_movimiento === 'ADICIONAL') movLabel = 'Tiempo adicional'

    return {
      id: String(r.id),
      workerId: String(r.trabajador_id),
      worker: r.workerName,
      date: r.dateFormatted,
      rawDate: r.fecha,
      movementType: r.tipo_movimiento,
      movementLabel: movLabel,
      minutesFormatted: formatMinutes(r.minutos),
      rawMinutes: r.minutos,
      balanceFormatted: formatMinutes(r.saldo_resultante),
      rawBalance: r.saldo_resultante,
      description: r.descripcion || ''
    }
  })
}

export async function registerTimeMovement({ trabajador_id, fecha, tipo_movimiento, minutos, descripcion }) {
  const numMinutes = parseInt(minutos, 10) || 0

  // Obtener saldo anterior
  const prevRows = await query(
    'SELECT saldo_resultante FROM control_tiempo WHERE trabajador_id = ? ORDER BY id DESC LIMIT 1',
    [trabajador_id]
  )
  const prevBalance = prevRows.length > 0 ? prevRows[0].saldo_resultante : 0
  const newBalance = prevBalance + numMinutes

  const result = await query(
    `INSERT INTO control_tiempo 
      (trabajador_id, fecha, tipo_movimiento, minutos, saldo_resultante, descripcion) 
     VALUES (?, ?, ?, ?, ?, ?)`,
    [trabajador_id, fecha || todayLocalIso(), tipo_movimiento, numMinutes, newBalance, descripcion || null]
  )

  return { id: result.insertId, saldo_resultante: newBalance }
}
