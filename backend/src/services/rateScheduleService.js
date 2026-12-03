import { query, withTransaction } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { addDays, describeDias, formatDmy, isIsoDate, parseDias, round2, serializeDias, toIso, weekdayCode, WEEKDAYS, WEEKDAY_LABELS, todayLocalIso } from '../utils/payPeriods.js'
import { lastPaidDate } from './payFrequencyService.js'

const MAX_RATE = 1000

/** Filas de tarifa individuales del trabajador, con sus días ya interpretados. */
export async function getRateRows(trabajadorId, q = query) {
  const rows = await q(
    `SELECT id, dias_aplicables, tarifa_por_hora, fecha_inicio, fecha_fin
     FROM tarifas WHERE trabajador_id = ? ORDER BY fecha_inicio ASC, id ASC`,
    [trabajadorId]
  )
  return rows
    .map(r => ({
      id: r.id,
      dias: parseDias(r.dias_aplicables),
      dias_texto: r.dias_aplicables,
      tarifa: Number(r.tarifa_por_hora),
      fecha_inicio: toIso(r.fecha_inicio),
      fecha_fin: toIso(r.fecha_fin)
    }))
    // Una tarifa reemplazada antes de empezar queda con fin < inicio: no aplica.
    .filter(r => !r.fecha_fin || r.fecha_fin >= r.fecha_inicio)
}

/**
 * Tarifa por hora vigente para una fecha según su día de semana, o null si no hay.
 * Si hubiera varias (datos antiguos), manda la más reciente.
 */
export function rateForDate(rows, iso) {
  const code = weekdayCode(iso)
  let best = null
  for (const r of rows) {
    if (r.fecha_inicio > iso || (r.fecha_fin && r.fecha_fin < iso) || !r.dias.includes(code)) continue
    if (!best || r.fecha_inicio > best.fecha_inicio || (r.fecha_inicio === best.fecha_inicio && r.id > best.id)) best = r
  }
  return best
}

/** Grupos de días con su tarifa vigentes en una fecha (para mostrar y editar). */
export function groupsOn(rows, iso) {
  const groups = []
  for (const code of WEEKDAYS) {
    // Se busca la tarifa de ese día de la semana en la semana de la fecha consultada.
    const probe = rows
      .filter(r => r.fecha_inicio <= iso && (!r.fecha_fin || r.fecha_fin >= iso) && r.dias.includes(code))
      .sort((a, b) => (a.fecha_inicio === b.fecha_inicio ? b.id - a.id : a.fecha_inicio < b.fecha_inicio ? 1 : -1))[0]
    if (!probe) continue
    const existing = groups.find(g => g.tarifa === probe.tarifa)
    if (existing) existing.dias.push(code)
    else groups.push({ tarifa: probe.tarifa, dias: [code], desde: probe.fecha_inicio })
  }
  return groups.map(g => ({ ...g, descripcion: describeDias(g.dias) }))
}

export async function getRateSchedule(trabajadorId, fecha) {
  const iso = isIsoDate(fecha) ? fecha : todayLocalIso()
  const rows = await getRateRows(trabajadorId)
  const grupos = groupsOn(rows, iso)
  const cubiertos = grupos.flatMap(g => g.dias)
  const historial = rows.map(r => ({
    id: r.id,
    dias: r.dias,
    descripcion: r.dias.length ? describeDias(r.dias) : `No reconocido: "${r.dias_texto}"`,
    tarifa: r.tarifa,
    desde: r.fecha_inicio,
    hasta: r.fecha_fin
  })).reverse()
  return {
    fecha: iso,
    grupos,
    diasSinTarifa: WEEKDAYS.filter(code => !cubiertos.includes(code)),
    historial
  }
}

/** Valida y normaliza los grupos: cada día de la semana en exactamente un grupo. */
export function normalizeGroups(grupos) {
  if (!Array.isArray(grupos) || grupos.length === 0) {
    throw httpError(400, 'Define al menos un grupo de días con su tarifa por hora', 'RATE_GROUPS_REQUIRED')
  }
  const seen = new Set()
  const normalized = grupos.map((g, i) => {
    const dias = Array.isArray(g?.dias) ? g.dias.filter(code => WEEKDAYS.includes(code)) : []
    if (dias.length === 0) throw httpError(400, `El grupo ${i + 1} no tiene días seleccionados`, 'RATE_GROUP_EMPTY')
    const tarifa = Number(g.tarifa)
    if (!Number.isFinite(tarifa) || tarifa <= 0 || tarifa > MAX_RATE) {
      throw httpError(400, `La tarifa del grupo ${i + 1} debe ser mayor que 0 y menor que S/ ${MAX_RATE}`, 'INVALID_RATE')
    }
    if (round2(tarifa) !== tarifa) throw httpError(400, `La tarifa del grupo ${i + 1} admite como máximo 2 decimales`, 'INVALID_RATE')
    for (const code of dias) {
      if (seen.has(code)) throw httpError(400, `El ${WEEKDAY_LABELS[code]} está en más de un grupo`, 'DAY_IN_TWO_GROUPS')
      seen.add(code)
    }
    return { dias, tarifa }
  })
  const missing = WEEKDAYS.filter(code => !seen.has(code))
  if (missing.length) {
    throw httpError(
      400,
      `Falta asignar tarifa a: ${missing.map(code => WEEKDAY_LABELS[code]).join(', ')}. Cada día de la semana debe tener una tarifa.`,
      'DAYS_WITHOUT_RATE'
    )
  }
  return normalized
}

export async function insertGroups(q, trabajadorId, grupos, fechaInicio) {
  for (const g of grupos) {
    await q(
      `INSERT INTO tarifas (trabajador_id, dias_aplicables, tarifa_por_hora, fecha_inicio, fecha_fin, estado)
       VALUES (?, ?, ?, ?, NULL, 'Activo')`,
      [trabajadorId, serializeDias(g.dias), g.tarifa, fechaInicio]
    )
  }
}

/**
 * Reemplaza el esquema de tarifas por día a partir de una fecha, conservando el historial.
 * No se permite afectar días que ya fueron pagados.
 */
export async function saveRateSchedule(trabajadorId, { grupos, fecha_inicio }, user) {
  if (!isIsoDate(fecha_inicio)) throw httpError(400, 'Indica una fecha de inicio válida', 'INVALID_DATE')
  const normalized = normalizeGroups(grupos)

  return withTransaction(async q => {
    const workers = await q('SELECT id, tipo_pago, fecha_ingreso FROM trabajadores WHERE id = ? FOR UPDATE', [trabajadorId])
    const worker = workers[0]
    if (!worker) throw httpError(404, 'Trabajador no encontrado', 'NOT_FOUND')
    if (worker.tipo_pago !== 'POR_HORAS') {
      throw httpError(400, 'Las tarifas por día solo aplican a trabajadores pagados por horas', 'NOT_HOURLY')
    }
    const paidUntil = await lastPaidDate(trabajadorId, q)
    if (paidUntil && fecha_inicio <= paidUntil) {
      throw httpError(
        409,
        `Ya hay pagos confirmados hasta el ${formatDmy(paidUntil)}. Las nuevas tarifas deben empezar el ${formatDmy(addDays(paidUntil, 1))} o después.`,
        'PERIOD_ALREADY_PAID'
      )
    }

    const before = await getRateRows(trabajadorId, q)
    const previous = groupsOn(before, addDays(fecha_inicio, -1))
    // Tarifas que seguían vigentes: se cierran el día anterior.
    await q(
      `UPDATE tarifas SET fecha_fin = ?, estado = 'Inactivo'
       WHERE trabajador_id = ? AND fecha_inicio < ? AND (fecha_fin IS NULL OR fecha_fin >= ?)`,
      [addDays(fecha_inicio, -1), trabajadorId, fecha_inicio, fecha_inicio]
    )
    // Tarifas programadas desde esa fecha o después: se reemplazan (quedan con rango vacío).
    await q(
      `UPDATE tarifas SET fecha_fin = DATE_SUB(fecha_inicio, INTERVAL 1 DAY), estado = 'Inactivo'
       WHERE trabajador_id = ? AND fecha_inicio >= ? AND (fecha_fin IS NULL OR fecha_fin >= fecha_inicio)`,
      [trabajadorId, fecha_inicio]
    )
    await insertGroups(q, trabajadorId, normalized, fecha_inicio)

    const describe = gs => gs.map(g => `${describeDias(g.dias)}: S/ ${g.tarifa.toFixed(2)}`).join(' | ') || '—'
    await q(
      `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
       VALUES ('trabajadores', ?, 'Cambio de tarifas por día', ?, ?, ?)`,
      [trabajadorId, describe(previous), `Desde ${formatDmy(fecha_inicio)} → ${describe(normalized)}`, user.nombre]
    )
  }).then(() => getRateSchedule(trabajadorId, fecha_inicio))
}
