import { query } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { formatDmy } from '../utils/payPeriods.js'
import { localToMinutes } from './biometricPairing.js'

// Regla única para TODAS las formas de registrar asistencia (manual, Excel/CSV y
// reloj biométrico): un trabajador puede tener varios turnos el mismo día, pero
// sus horarios no pueden cruzarse. Un turno cuya salida es menor que la entrada
// termina al día siguiente (turno nocturno).

const DAY = 24 * 60

const hhmm = t => String(t || '').slice(0, 5)

/**
 * Intervalo [inicio, fin) en minutos absolutos. Un turno sin salida ocupa solo
 * el minuto de su entrada: así otro turno no puede empezar a la misma hora.
 */
export function shiftInterval(fecha, horaEntrada, horaSalida) {
  const start = localToMinutes(`${String(fecha).slice(0, 10)} ${String(horaEntrada).slice(0, 8)}`)
  if (!horaSalida) return { start, end: start + 1 }
  const outOfDay = localToMinutes(`${String(fecha).slice(0, 10)} ${String(horaSalida).slice(0, 8)}`)
  const end = outOfDay > start ? outOfDay : outOfDay + DAY
  return { start, end }
}

export const overlaps = (a, b) => a.start < b.end && b.start < a.end

export function describeShift(row) {
  const salida = row.hora_salida ? hhmm(row.hora_salida) : 'sin salida'
  return `${formatDmy(String(row.fecha).slice(0, 10))} ${hhmm(row.hora_entrada)}–${salida}`
}

/**
 * Devuelve la asistencia existente que se cruza con el turno indicado, o null.
 * Revisa el día anterior y el siguiente por los turnos que pasan la medianoche.
 */
export async function findOverlappingAttendance(trabajadorId, fecha, horaEntrada, horaSalida, { excludeId = null, q = query } = {}) {
  const target = shiftInterval(fecha, horaEntrada, horaSalida)
  const rows = await q(
    `SELECT id, DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha, hora_entrada, hora_salida, origen
     FROM asistencias
     WHERE trabajador_id = ? AND fecha BETWEEN DATE_SUB(?, INTERVAL 1 DAY) AND DATE_ADD(?, INTERVAL 1 DAY)
       AND (? IS NULL OR id <> ?)
     ORDER BY fecha, hora_entrada`,
    [trabajadorId, fecha, fecha, excludeId, excludeId]
  )
  return rows.find(r => overlaps(target, shiftInterval(r.fecha, r.hora_entrada, r.hora_salida))) || null
}

export function overlapMessage(existing) {
  const origen = { BIOMETRICO: 'del reloj', IMPORTACION: 'importada', MANUAL: 'registrada a mano' }[existing.origen] || ''
  return `Se cruza con otra asistencia ${origen} (${describeShift(existing)}).`.replace('  ', ' ')
}

/** Lanza 409 si el turno se cruza con otra asistencia del trabajador. */
export async function assertNoOverlap(trabajadorId, fecha, horaEntrada, horaSalida, opts) {
  const existing = await findOverlappingAttendance(trabajadorId, fecha, horaEntrada, horaSalida, opts)
  if (existing) {
    throw httpError(409, overlapMessage(existing), 'ATTENDANCE_OVERLAP', { asistenciaId: existing.id })
  }
}
