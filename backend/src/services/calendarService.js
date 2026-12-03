import { query } from '../config/db.js'

export async function getAllCalendarEvents() {
  const rows = await query(`
    SELECT 
      id,
      nombre,
      DATE_FORMAT(fecha_inicio, '%d/%m/%Y') AS startFormatted,
      fecha_inicio,
      DATE_FORMAT(fecha_fin, '%d/%m/%Y') AS endFormatted,
      fecha_fin,
      tipo,
      tipo_modificacion_tarifa,
      valor,
      estado
    FROM calendario_laboral
    ORDER BY fecha_inicio ASC
  `)

  return rows.map(r => ({
    id: String(r.id),
    name: r.nombre,
    startDate: r.startFormatted,
    endDate: r.endFormatted,
    rawStartDate: r.fecha_inicio,
    rawEndDate: r.fecha_fin,
    type: r.tipo,
    rateModification: r.tipo_modificacion_tarifa,
    value: Number(r.valor),
    status: r.estado
  }))
}

export async function createCalendarEvent({ nombre, fecha_inicio, fecha_fin, tipo, tipo_modificacion_tarifa, valor }) {
  const result = await query(
    `INSERT INTO calendario_laboral 
      (nombre, fecha_inicio, fecha_fin, tipo, tipo_modificacion_tarifa, valor, estado) 
     VALUES (?, ?, ?, ?, ?, ?, 'Activo')`,
    [nombre, fecha_inicio, fecha_fin, tipo || 'FERIADO', tipo_modificacion_tarifa || 'NINGUNA', valor || 0]
  )
  return { id: result.insertId }
}
