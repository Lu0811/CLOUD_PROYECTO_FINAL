import { query, withTransaction } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { addDays, formatDmy, isIsoDate, toIso, WEEKDAYS } from '../utils/payPeriods.js'
import { toLocalString } from './zkClient.js'

// Horario fijo semanal de los trabajadores con sueldo fijo. Se usa como referencia
// para el saldo de tiempo del Tareo (debe tiempo / tiempo de más). No cambia el sueldo.

const DIA_DB = { LUN: 'LUNES', MAR: 'MARTES', MIE: 'MIERCOLES', JUE: 'JUEVES', VIE: 'VIERNES', SAB: 'SABADO', DOM: 'DOMINGO' }
const DIA_CODE = Object.fromEntries(Object.entries(DIA_DB).map(([k, v]) => [v, k]))
const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/

const toMin = hhmm => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
const pad = hhmm => (hhmm.length === 4 ? `0${hhmm}` : hhmm)

/** Valida y ordena los días: [{ dia: 'LUN', entrada: '08:00', salida: '16:00' }]. */
export function normalizeSchedule(dias) {
  if (!Array.isArray(dias)) throw httpError(400, 'El horario no es válido', 'INVALID_SCHEDULE')
  const seen = new Set()
  const out = []
  for (const d of dias) {
    const dia = String(d?.dia || '').toUpperCase()
    if (!WEEKDAYS.includes(dia)) throw httpError(400, `Día no válido: ${d?.dia}`, 'INVALID_SCHEDULE')
    if (seen.has(dia)) throw httpError(400, `El ${DIA_DB[dia].toLowerCase()} está repetido en el horario`, 'INVALID_SCHEDULE')
    seen.add(dia)
    const entrada = String(d.entrada || '').trim()
    const salida = String(d.salida || '').trim()
    if (!TIME_RE.test(entrada) || !TIME_RE.test(salida)) {
      throw httpError(400, `Revisa las horas del ${DIA_DB[dia].toLowerCase()} (formato HH:MM)`, 'INVALID_SCHEDULE')
    }
    const minutos = (toMin(pad(salida)) - toMin(pad(entrada)) + 1440) % 1440
    if (minutos === 0) throw httpError(400, `El ${DIA_DB[dia].toLowerCase()} tiene la misma hora de entrada y salida`, 'INVALID_SCHEDULE')
    if (minutos > 16 * 60) throw httpError(400, `El turno del ${DIA_DB[dia].toLowerCase()} dura más de 16 horas: revisa las horas`, 'INVALID_SCHEDULE')
    out.push({ dia, entrada: pad(entrada), salida: pad(salida), minutos })
  }
  return out.sort((a, b) => WEEKDAYS.indexOf(a.dia) - WEEKDAYS.indexOf(b.dia))
}

export async function insertSchedule(q, trabajadorId, dias, fechaInicio) {
  for (const d of dias) {
    await q(
      `INSERT INTO horarios (trabajador_id, dia_semana, hora_entrada_esperada, hora_salida_esperada, minutos_esperados, fecha_inicio_vigencia, estado)
       VALUES (?, ?, ?, ?, ?, ?, 'Activo')`,
      [trabajadorId, DIA_DB[d.dia], d.entrada, d.salida, d.minutos, fechaInicio]
    )
  }
}

/** Horario vigente en una fecha (por defecto hoy, o el próximo si aún no empieza). */
export async function getWorkSchedule(trabajadorId, fecha) {
  const rows = await query(
    `SELECT dia_semana, TIME_FORMAT(hora_entrada_esperada, '%H:%i') AS entrada, TIME_FORMAT(hora_salida_esperada, '%H:%i') AS salida,
            fecha_inicio_vigencia, fecha_fin_vigencia
     FROM horarios WHERE trabajador_id = ? ORDER BY fecha_inicio_vigencia DESC, id DESC`,
    [trabajadorId]
  )
  const iso = fecha || toLocalString(new Date()).slice(0, 10)
  const valid = rows.filter(r => !r.fecha_fin_vigencia || toIso(r.fecha_fin_vigencia) >= toIso(r.fecha_inicio_vigencia))
  let current = valid.filter(r => toIso(r.fecha_inicio_vigencia) <= iso && (!r.fecha_fin_vigencia || toIso(r.fecha_fin_vigencia) >= iso))
  if (!current.length) {
    // Si todavía no empieza, se muestra el que viene.
    const next = valid.filter(r => toIso(r.fecha_inicio_vigencia) > iso && !r.fecha_fin_vigencia)
    const start = next.length ? toIso(next[next.length - 1].fecha_inicio_vigencia) : null
    current = next.filter(r => toIso(r.fecha_inicio_vigencia) === start)
  }
  const desde = current.length ? toIso(current[0].fecha_inicio_vigencia) : null
  return {
    desde,
    dias: current
      .map(r => ({ dia: DIA_CODE[r.dia_semana], entrada: r.entrada, salida: r.salida }))
      .sort((a, b) => WEEKDAYS.indexOf(a.dia) - WEEKDAYS.indexOf(b.dia))
  }
}

/**
 * Reemplaza el horario desde una fecha. El anterior se conserva hasta el día previo
 * (los saldos de tiempo pasados no cambian). Una lista vacía deja al trabajador sin horario.
 */
export async function saveWorkSchedule(trabajadorId, { dias, fecha_inicio }, user) {
  if (!isIsoDate(fecha_inicio)) throw httpError(400, 'Indica desde qué fecha aplica el horario', 'INVALID_DATE')
  const normalized = normalizeSchedule(dias)

  await withTransaction(async q => {
    const [worker] = await q('SELECT id, nombres, apellidos, tipo_pago FROM trabajadores WHERE id = ? FOR UPDATE', [trabajadorId])
    if (!worker) throw httpError(404, 'Trabajador no encontrado', 'NOT_FOUND')
    if (worker.tipo_pago !== 'SUELDO_FIJO') {
      throw httpError(400, 'El horario fijo solo aplica a trabajadores con sueldo fijo', 'NOT_FIXED_SALARY')
    }
    const previousDay = addDays(fecha_inicio, -1)
    // Lo vigente termina el día anterior; lo programado desde esa fecha en adelante se reemplaza.
    await q(
      `UPDATE horarios SET fecha_fin_vigencia = ?, estado = 'Inactivo'
       WHERE trabajador_id = ? AND fecha_inicio_vigencia < ? AND (fecha_fin_vigencia IS NULL OR fecha_fin_vigencia >= ?)`,
      [previousDay, trabajadorId, fecha_inicio, fecha_inicio]
    )
    await q(
      `UPDATE horarios SET fecha_fin_vigencia = DATE_SUB(fecha_inicio_vigencia, INTERVAL 1 DAY), estado = 'Inactivo'
       WHERE trabajador_id = ? AND fecha_inicio_vigencia >= ?`,
      [trabajadorId, fecha_inicio]
    )
    await insertSchedule(q, trabajadorId, normalized, fecha_inicio)

    const resumen = normalized.length
      ? normalized.map(d => `${d.dia} ${d.entrada}-${d.salida}`).join(', ')
      : 'Sin horario'
    await q(
      `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
       VALUES ('horarios', ?, 'Cambio de horario', '—', ?, ?)`,
      [trabajadorId, `Desde ${formatDmy(fecha_inicio)}: ${resumen}`.slice(0, 255), user?.nombre || 'Sistema']
    )
  })
  // Se lee después de confirmar la transacción.
  return getWorkSchedule(trabajadorId, fecha_inicio)
}
