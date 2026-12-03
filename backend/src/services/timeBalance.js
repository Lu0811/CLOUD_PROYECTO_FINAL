import { query } from '../config/db.js'
import { toIso } from '../utils/payPeriods.js'

// Saldo de tiempo de los trabajadores con sueldo fijo: compara lo marcado con su
// horario. Es solo informativo: nunca cambia el sueldo. La dueña decide si paga
// el tiempo de más (en Adicionales) o si hace recuperar el tiempo que deben.

export const TOLERANCE_MINUTES = 5

const DIA_SEMANA = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO']

const toMin = hhmm => {
  const [h, m] = String(hhmm).split(':').map(Number)
  return h * 60 + m
}

/** Diferencia firmada b − a en minutos, eligiendo el sentido más corto (sirve para turnos que pasan la medianoche). */
function signedDelta(a, b) {
  let d = (toMin(b) - toMin(a)) % 1440
  if (d > 720) d -= 1440
  if (d < -720) d += 1440
  return d
}

const span = (entrada, salida) => {
  const d = (toMin(salida) - toMin(entrada) + 1440) % 1440
  return d === 0 ? 1440 : d
}

export async function getScheduleRows(trabajadorId) {
  const rows = await query(
    `SELECT dia_semana, TIME_FORMAT(hora_entrada_esperada, '%H:%i') AS entrada, TIME_FORMAT(hora_salida_esperada, '%H:%i') AS salida,
            fecha_inicio_vigencia, fecha_fin_vigencia
     FROM horarios WHERE trabajador_id = ?`,
    [trabajadorId]
  )
  return rows.map(r => ({
    dia: r.dia_semana,
    entrada: r.entrada,
    salida: r.salida,
    desde: toIso(r.fecha_inicio_vigencia),
    hasta: r.fecha_fin_vigencia ? toIso(r.fecha_fin_vigencia) : null
  }))
}

/** Horario de un día concreto, o null si ese día descansa (o no tiene horario). */
export function scheduleOn(rows, iso) {
  const dia = DIA_SEMANA[new Date(`${iso}T00:00:00Z`).getUTCDay()]
  const row = rows.find(r => r.dia === dia && r.desde <= iso && (!r.hasta || r.hasta >= iso))
  return row ? { entrada: row.entrada, salida: row.salida, minutos: span(row.entrada, row.salida) } : null
}

/** ¿Tiene horario vigente en alguna fecha entre inicio y fin? */
export function hasScheduleBetween(rows, inicio, fin) {
  return rows.some(r => r.desde <= fin && (!r.hasta || r.hasta >= inicio))
}

/**
 * Compara las marcaciones de un día con su horario.
 * @param shifts [{ entry: 'HH:MM', exitTime: 'HH:MM' | null, minutos }] ordenadas por entrada
 * @returns null si no hay nada que comparar, o { minutos (firmado: − debe, + de más), tipo, detalle, partes }
 */
export function compareDay(schedule, shifts) {
  if (!shifts.length) {
    if (!schedule) return null
    return { minutos: -schedule.minutos, tipo: 'FALTA', detalle: `Horario ${schedule.entrada} – ${schedule.salida} · no marcó`, partes: { falta: schedule.minutos } }
  }
  if (shifts.some(s => !s.exitTime)) {
    return { minutos: 0, tipo: 'SIN_SALIDA', detalle: 'Falta la hora de salida: no se puede comparar', partes: {} }
  }
  if (!schedule) {
    const worked = shifts.reduce((a, s) => a + (s.minutos || 0), 0)
    return worked > TOLERANCE_MINUTES
      ? { minutos: worked, tipo: 'DESCANSO', detalle: 'Trabajó en su día de descanso', partes: { extra: worked } }
      : null
  }

  const first = shifts[0].entry
  const last = shifts[shifts.length - 1].exitTime
  const llegada = signedDelta(schedule.entrada, first) // + tarde, − temprano
  const salida = signedDelta(schedule.salida, last) // + se quedó, − se fue antes
  // Pausas entre turnos del mismo día dentro del horario (p. ej. salió a almorzar y volvió).
  const worked = shifts.reduce((a, s) => a + (s.minutos || 0), 0)
  const presence = span(first, last)
  const pausa = Math.max(0, presence - worked)

  const tarde = llegada > TOLERANCE_MINUTES ? llegada : 0
  const antes = salida < -TOLERANCE_MINUTES ? -salida : 0
  const extra = (llegada < -TOLERANCE_MINUTES ? -llegada : 0) + (salida > TOLERANCE_MINUTES ? salida : 0)
  const pausaDebe = pausa > TOLERANCE_MINUTES ? pausa : 0
  const minutos = extra - tarde - antes - pausaDebe
  if (!tarde && !antes && !extra && !pausaDebe) return null

  const textos = []
  if (Math.abs(llegada) > TOLERANCE_MINUTES) textos.push(`llegó ${first}`)
  if (Math.abs(salida) > TOLERANCE_MINUTES) textos.push(`salió ${last}`)
  if (pausaDebe) textos.push(`${fmt(pausaDebe)} h fuera entre turnos`)
  return {
    minutos,
    tipo: minutos < 0 ? 'DEBE' : 'EXTRA',
    detalle: `Horario ${schedule.entrada} – ${schedule.salida} · ${textos.join(', ')}`,
    partes: { tarde, antes: antes + pausaDebe, extra }
  }
}

/** "3:05" a partir de minutos (sin signo). */
export function fmt(minutes) {
  const m = Math.abs(Math.round(minutes))
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

/** Suma los resultados diarios en un resumen para mostrar. */
export function summarize(results) {
  const s = { saldo: 0, tardanzas: { dias: 0, minutos: 0 }, salidas: { dias: 0, minutos: 0 }, faltas: { dias: 0, minutos: 0 }, extra: { dias: 0, minutos: 0 }, sinSalida: 0 }
  for (const r of results) {
    if (!r) continue
    s.saldo += r.minutos
    if (r.tipo === 'SIN_SALIDA') s.sinSalida++
    if (r.partes.falta) { s.faltas.dias++; s.faltas.minutos += r.partes.falta }
    if (r.partes.tarde) { s.tardanzas.dias++; s.tardanzas.minutos += r.partes.tarde }
    if (r.partes.antes) { s.salidas.dias++; s.salidas.minutos += r.partes.antes }
    if (r.partes.extra) { s.extra.dias++; s.extra.minutos += r.partes.extra }
  }
  return s
}
