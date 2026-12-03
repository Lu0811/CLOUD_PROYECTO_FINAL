import { query } from '../config/db.js'
import { todayLocalIso } from '../utils/payPeriods.js'

export async function getAllSchedules(filters = {}) {
  let sql = `
    SELECT 
      h.id,
      h.trabajador_id,
      CONCAT(t.nombres, ' ', t.apellidos) AS workerName,
      t.cargo,
      h.dia_semana,
      TIME_FORMAT(h.hora_entrada_esperada, '%H:%i') AS entry,
      TIME_FORMAT(h.hora_salida_esperada, '%H:%i') AS exitTime,
      h.minutos_esperados,
      DATE_FORMAT(h.fecha_inicio_vigencia, '%d/%m/%Y') AS validFrom,
      h.estado
    FROM horarios h
    JOIN trabajadores t ON h.trabajador_id = t.id
    WHERE h.fecha_fin_vigencia IS NULL
  `
  const params = []

  if (filters.trabajador_id) {
    sql += ` AND h.trabajador_id = ?`
    params.push(filters.trabajador_id)
  }

  sql += ` ORDER BY h.trabajador_id ASC, FIELD(h.dia_semana, 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO')`

  return await query(sql, params)
}

export async function saveSchedule({ trabajador_id, dia_semana, hora_entrada_esperada, hora_salida_esperada, minutos_esperados, fecha_inicio_vigencia }) {
  const startDate = fecha_inicio_vigencia || todayLocalIso()

  // Cerrar horario anterior para este día de la semana si existe
  await query(
    `UPDATE horarios 
     SET fecha_fin_vigencia = DATE_SUB(?, INTERVAL 1 DAY), estado = 'Inactivo' 
     WHERE trabajador_id = ? AND dia_semana = ? AND fecha_fin_vigencia IS NULL`,
    [startDate, trabajador_id, dia_semana]
  )

  const result = await query(
    `INSERT INTO horarios 
      (trabajador_id, dia_semana, hora_entrada_esperada, hora_salida_esperada, minutos_esperados, fecha_inicio_vigencia, fecha_fin_vigencia, estado) 
     VALUES (?, ?, ?, ?, ?, ?, NULL, 'Activo')`,
    [trabajador_id, dia_semana, hora_entrada_esperada, hora_salida_esperada, minutos_esperados || 480, startDate]
  )

  return { id: result.insertId }
}
