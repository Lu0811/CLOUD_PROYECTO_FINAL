/**
 * Liquidación por período (semanal o mensual).
 *
 * Única fuente del cálculo: la pantalla muestra la previsualización de este
 * servicio y la confirmación vuelve a calcular dentro de una transacción. Si el
 * total cambió desde que se mostró, el pago no se registra.
 *
 * Reglas:
 *  - Por horas: todas las asistencias con entrada y salida del período ×
 *    tarifa del día (la tarifa fijada en el propio día, si existe; si no, la
 *    del grupo de días vigente). Sin tarifa para un día → error explícito.
 *  - Sueldo fijo: solo frecuencia mensual; sueldo vigente del período.
 *  - Ajustes existentes: horas extra aprobadas, trabajos extra registrados y
 *    cobro de descuentos pendientes (monto elegido, nunca mayor que la deuda ni
 *    que el bruto).
 *  - Un período pagado queda congelado. No puede confirmarse otro período que
 *    se superponga con uno pagado: las mismas horas nunca se pagan dos veces.
 */
import { query, withTransaction } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { addDays, buildPeriods, describeDias, formatDmy, isIsoDate, round2, toIso, weekdayCode, WEEKDAY_LABELS, todayLocalIso } from '../utils/payPeriods.js'
import { getFrequencySegments } from './payFrequencyService.js'
import { getRateRows, rateForDate } from './rateScheduleService.js'
import { compareDay, getScheduleRows, hasScheduleBetween, scheduleOn, summarize } from './timeBalance.js'
import { toLocalString } from './zkClient.js'

const OVERTIME_PAYABLE = ['APROBADA', 'PAGADA']
const EXTRA_WORK_PAYABLE = ['Registrado', 'Aprobado', 'Pagado']

function minutesToHHMM(total) {
  const m = Math.max(0, Number(total) || 0)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

async function loadWorker(trabajadorId, q, lock = false) {
  const rows = await q(
    `SELECT id, dni, nombres, apellidos, cargo, tipo_pago, fecha_ingreso, fecha_salida, estado
     FROM trabajadores WHERE id = ? ${lock ? 'FOR UPDATE' : ''}`,
    [trabajadorId]
  )
  if (!rows[0]) throw httpError(404, 'Trabajador no encontrado', 'NOT_FOUND')
  const w = rows[0]
  return {
    ...w,
    nombre: `${w.nombres} ${w.apellidos}`.trim(),
    employment: { ingreso: toIso(w.fecha_ingreso), salida: toIso(w.fecha_salida) }
  }
}

async function paidPayments(trabajadorId, desde, hasta, q) {
  return q(
    `SELECT id, frecuencia, periodo_inicio, periodo_fin, horas_trabajadas_minutos, pago_base, horas_extras,
            trabajos_extras, descuentos, total, estado, DATE_FORMAT(fecha_pago, '%d/%m/%Y %H:%i') AS fecha_pago,
            pagado_por_nombre
     FROM pagos
     WHERE trabajador_id = ? AND estado = 'PAGADO' AND periodo_inicio <= ? AND periodo_fin >= ?
     ORDER BY periodo_inicio`,
    [trabajadorId, hasta, desde]
  ).then(rows => rows.map(r => ({ ...r, periodo_inicio: toIso(r.periodo_inicio), periodo_fin: toIso(r.periodo_fin) })))
}

/**
 * Pago que cubre el período completo. Normalmente coincide exactamente; un pago
 * antiguo puede ser más amplio (p. ej. un mes completo pagado antes de que el
 * período se recortara por la fecha de ingreso) y también cuenta como su pago.
 */
function coveringPayment(paid, period) {
  return paid.find(x => x.periodo_inicio <= period.inicio && x.periodo_fin >= period.fin) || null
}

/** Períodos de pago de un año (los que terminan en ese año), con su estado. */
export async function listPeriods(trabajadorId, { anio, frecuencia } = {}) {
  const year = Number(anio)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw httpError(400, 'Año inválido', 'INVALID_YEAR')
  const worker = await loadWorker(trabajadorId, query)
  const segments = await getFrequencySegments(trabajadorId)
  if (segments.length === 0) {
    throw httpError(409, 'El trabajador no tiene frecuencia de pago configurada', 'NO_FREQUENCY')
  }
  const desde = `${year}-01-01`
  const hasta = `${year}-12-31`
  let periods = buildPeriods(segments, worker.employment, addDays(desde, -6), hasta).filter(p => p.anio === year)
  if (frecuencia) periods = periods.filter(p => p.frecuencia === frecuencia)

  const paid = await paidPayments(trabajadorId, addDays(desde, -6), hasta, query)
  const today = todayLocalIso()
  return periods.map(p => {
    const exact = coveringPayment(paid, p)
    const overlapping = paid.find(x => x !== exact && x.periodo_inicio <= p.fin && x.periodo_fin >= p.inicio)
    return {
      ...p,
      estado: exact ? 'PAGADO' : overlapping ? 'BLOQUEADO' : p.inicio > today ? 'FUTURO' : 'PENDIENTE',
      total: exact ? Number(exact.total) : null,
      actual: p.inicio <= today && today <= p.fin
    }
  })
}

async function findPeriod(worker, periodoInicio, q) {
  if (!isIsoDate(periodoInicio)) throw httpError(400, 'Período inválido', 'INVALID_PERIOD')
  const segments = await getFrequencySegments(worker.id, q)
  if (segments.length === 0) throw httpError(409, 'El trabajador no tiene frecuencia de pago configurada', 'NO_FREQUENCY')
  const period = buildPeriods(segments, worker.employment, periodoInicio, addDays(periodoInicio, 1))
    .find(p => p.inicio === periodoInicio)
  if (!period) {
    throw httpError(400, `No existe un período de pago que empiece el ${formatDmy(periodoInicio)} para este trabajador`, 'INVALID_PERIOD')
  }
  return period
}

/**
 * Sugerencias para sueldo fijo (NO se aplican solas: la dueña decide si registra un
 * descuento o un trabajo extra):
 *  - prorrateo: si entró o salió dentro del mes, lo que correspondería por los días contratados
 *    (sueldo ÷ 30 × días, mes comercial de 30 días);
 *  - tiempo: el saldo de tiempo del período según su horario, valorizado a sueldo ÷ 30 ÷ 8 por hora.
 */
async function fixedSalarySuggestions(worker, period, sueldo, asistencias) {
  const out = {}
  const naturalMonth = period.inicio.endsWith('-01') && period.fin === endOfMonthIso(period.inicio)
  if (!naturalMonth) {
    const dias = Math.min(30, daysBetween(period.inicio, period.fin) + 1)
    const proporcional = round2((sueldo / 30) * dias)
    out.prorrateo = { dias, proporcional, sugerido: round2(sueldo - proporcional) }
  }

  const schedule = await getScheduleRows(worker.id)
  if (hasScheduleBetween(schedule, period.inicio, period.fin)) {
    const today = toLocalString(new Date()).slice(0, 10)
    const byDate = new Map()
    for (const a of asistencias) {
      const iso = toIso(a.fecha)
      if (!byDate.has(iso)) byDate.set(iso, [])
      byDate.get(iso).push({ entry: a.entrada, exitTime: a.salida, minutos: Number(a.minutos_trabajados) || 0 })
    }
    const results = []
    for (let iso = period.inicio; iso <= period.fin && iso < today; iso = addDays(iso, 1)) {
      results.push(compareDay(scheduleOn(schedule, iso), byDate.get(iso) || []))
    }
    const s = summarize(results)
    if (s.saldo !== 0) {
      const valorHora = round2(sueldo / 30 / 8)
      out.tiempo = {
        saldoMinutos: s.saldo,
        valorHora,
        monto: round2((Math.abs(s.saldo) / 60) * (sueldo / 30 / 8)),
        faltas: s.faltas.dias,
        tardanzas: s.tardanzas.dias
      }
    }
  }
  return Object.keys(out).length ? out : null
}

const endOfMonthIso = iso => {
  const [y, m] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)

async function computeBase(worker, period, q, errores, advertencias) {
  const asistencias = await q(
    `SELECT id, fecha, TIME_FORMAT(hora_entrada, '%H:%i') AS entrada, TIME_FORMAT(hora_salida, '%H:%i') AS salida,
            minutos_trabajados, tarifa_hora, estado
     FROM asistencias WHERE trabajador_id = ? AND fecha BETWEEN ? AND ?
     ORDER BY fecha, hora_entrada`,
    [worker.id, period.inicio, period.fin]
  )
  const sinSalida = asistencias.filter(a => !a.salida)
  if (sinSalida.length) {
    advertencias.push(`${sinSalida.length} asistencia(s) sin hora de salida no se pagan hasta completarlas: ${sinSalida.map(a => formatDmy(toIso(a.fecha))).join(', ')}`)
  }
  const registradas = asistencias.filter(a => a.salida && Number(a.minutos_trabajados) > 0)
  const minutos = registradas.reduce((acc, a) => acc + Number(a.minutos_trabajados), 0)
  const dias = new Set(registradas.map(a => toIso(a.fecha))).size

  if (worker.tipo_pago === 'SUELDO_FIJO') {
    if (period.frecuencia !== 'MENSUAL') {
      errores.push('Los trabajadores con sueldo fijo solo se pagan mensualmente. Corrige su frecuencia de pago.')
      return { tipo: 'SUELDO_FIJO', importe: 0, minutos, dias, detalleDias: [], grupos: [] }
    }
    const sueldos = await q(
      `SELECT sueldo, fecha_inicio FROM historial_sueldos
       WHERE trabajador_id = ? AND fecha_inicio <= ? AND (fecha_fin IS NULL OR fecha_fin >= ?)
       ORDER BY fecha_inicio DESC, id DESC LIMIT 1`,
      [worker.id, period.fin, period.inicio]
    )
    if (!sueldos[0]) {
      errores.push(`No hay un sueldo registrado vigente entre el ${formatDmy(period.inicio)} y el ${formatDmy(period.fin)}. Regístralo en Tarifas y sueldo.`)
      return { tipo: 'SUELDO_FIJO', importe: 0, minutos, dias, detalleDias: [], grupos: [] }
    }
    const sueldo = Number(sueldos[0].sueldo)
    return {
      tipo: 'SUELDO_FIJO', importe: round2(sueldo), sueldoMensual: sueldo, minutos, dias, detalleDias: [], grupos: [],
      sugerencias: await fixedSalarySuggestions(worker, period, sueldo, asistencias)
    }
  }

  const rateRows = await getRateRows(worker.id, q)
  const detalleDias = []
  const sinTarifa = []
  for (const a of registradas) {
    const fecha = toIso(a.fecha)
    const fijada = a.tarifa_hora != null ? Number(a.tarifa_hora) : null
    const esquema = rateForDate(rateRows, fecha)
    const tarifa = fijada ?? esquema?.tarifa ?? null
    if (tarifa == null) {
      sinTarifa.push(fecha)
      continue
    }
    const min = Number(a.minutos_trabajados)
    detalleDias.push({
      id: a.id,
      fecha,
      dia: WEEKDAY_LABELS[weekdayCode(fecha)],
      entrada: a.entrada,
      salida: a.salida,
      minutos: min,
      horas: minutesToHHMM(min),
      tarifa,
      origenTarifa: fijada != null ? 'Tarifa fijada en el día' : describeDias(esquema.dias),
      importe: round2((min / 60) * tarifa)
    })
  }
  if (sinTarifa.length) {
    errores.push(`No hay tarifa por hora para: ${sinTarifa.map(f => `${WEEKDAY_LABELS[weekdayCode(f)]} ${formatDmy(f)}`).join(', ')}. Configura las tarifas por día del trabajador.`)
  }

  const grupos = []
  for (const d of detalleDias) {
    const key = `${d.origenTarifa}|${d.tarifa}`
    let g = grupos.find(x => x.key === key)
    if (!g) grupos.push(g = { key, descripcion: d.origenTarifa, tarifa: d.tarifa, dias: 0, minutos: 0, importe: 0 })
    g.dias += 1
    g.minutos += d.minutos
    g.importe = round2(g.importe + d.importe)
  }
  return {
    tipo: 'POR_HORAS',
    importe: round2(detalleDias.reduce((acc, d) => acc + d.importe, 0)),
    minutos,
    dias,
    detalleDias,
    grupos: grupos.map(({ key, ...g }) => ({ ...g, horas: minutesToHHMM(g.minutos) }))
  }
}

async function pendingDebts(trabajadorId, hasta, q, lock = false) {
  const rows = await q(
    `SELECT id, concepto, fecha, monto, monto_amortizado, saldo_pendiente, observacion
     FROM descuentos
     WHERE trabajador_id = ? AND estado NOT IN ('ANULADO', 'PAGADO') AND saldo_pendiente > 0 AND fecha <= ?
     ORDER BY fecha, id ${lock ? 'FOR UPDATE' : ''}`,
    [trabajadorId, hasta]
  )
  return rows.map(r => ({
    id: r.id,
    concepto: r.concepto,
    fecha: toIso(r.fecha),
    monto: Number(r.monto),
    amortizado: Number(r.monto_amortizado),
    saldo: Number(r.saldo_pendiente),
    observacion: r.observacion || ''
  }))
}

/**
 * Calcula la liquidación de un período sin escribir nada.
 * @param descuentoSolicitado monto a cobrar de las deudas pendientes (por defecto, lo máximo posible).
 */
export async function previewPeriod(trabajadorId, periodoInicio, { descuentoSolicitado } = {}, q = query, lock = false) {
  const worker = await loadWorker(trabajadorId, q, lock)
  const period = await findPeriod(worker, periodoInicio, q)
  const errores = []
  const advertencias = []

  const paid = await paidPayments(worker.id, period.inicio, period.fin, q)
  const exact = coveringPayment(paid, period)
  const overlapping = paid.filter(p => p !== exact)

  const trabajador = {
    id: String(worker.id), dni: worker.dni, nombre: worker.nombre, cargo: worker.cargo, tipoPago: worker.tipo_pago
  }

  if (exact) {
    const amortizaciones = await q(
      `SELECT a.descuento_id AS id, d.concepto, d.fecha, a.monto
       FROM pago_amortizaciones a JOIN descuentos d ON d.id = a.descuento_id
       WHERE a.pago_id = ? ORDER BY d.fecha, d.id`,
      [exact.id]
    )
    const base = await computeBase(worker, period, q, [], [])
    return {
      periodo: period,
      trabajador,
      estado: 'PAGADO',
      pago: {
        id: String(exact.id),
        fechaPago: exact.fecha_pago,
        pagadoPor: exact.pagado_por_nombre
      },
      base: { ...base, importe: Number(exact.pago_base), minutos: Number(exact.horas_trabajadas_minutos), horas: minutesToHHMM(exact.horas_trabajadas_minutos) },
      horasExtra: { total: Number(exact.horas_extras), items: [] },
      trabajosExtra: { total: Number(exact.trabajos_extras), items: [] },
      descuentos: {
        aplicado: Number(exact.descuentos),
        detalle: amortizaciones.map(a => ({ id: a.id, concepto: a.concepto, fecha: toIso(a.fecha), monto: Number(a.monto) })),
        pendientes: [], totalPendiente: 0, maximoAplicable: 0
      },
      bruto: round2(Number(exact.pago_base) + Number(exact.horas_extras) + Number(exact.trabajos_extras)),
      neto: Number(exact.total),
      errores: [],
      advertencias: [],
      puedeConfirmar: false
    }
  }

  if (overlapping.length) {
    errores.push(`Estas fechas ya fueron pagadas en otro período (${overlapping.map(p => `${formatDmy(p.periodo_inicio)} – ${formatDmy(p.periodo_fin)}`).join(', ')}). No se pueden pagar dos veces.`)
  }
  if (period.parcial) {
    advertencias.push(`Período parcial: solo incluye del ${formatDmy(period.inicio)} al ${formatDmy(period.fin)} (ingreso, cese o cambio de frecuencia).`)
  }

  const base = await computeBase(worker, period, q, errores, advertencias)

  const overtimeRows = await q(
    `SELECT id, fecha, minutos, tarifa_aplicada, monto, estado, observacion
     FROM horas_extras WHERE trabajador_id = ? AND fecha BETWEEN ? AND ? ORDER BY fecha, id`,
    [worker.id, period.inicio, period.fin]
  )
  const overtime = overtimeRows.filter(o => OVERTIME_PAYABLE.includes(o.estado))
  const overtimePending = overtimeRows.filter(o => o.estado === 'PENDIENTE')
  if (overtimePending.length) {
    advertencias.push(`${overtimePending.length} registro(s) de horas extra están pendientes de aprobación y no se incluyen.`)
  }

  const extraRows = await q(
    `SELECT r.id, r.fecha, c.nombre AS trabajo, r.precio_aplicado, r.estado, r.observacion
     FROM registro_trabajos_extras r JOIN catalogo_trabajos_extras c ON c.id = r.trabajo_id
     WHERE r.trabajador_id = ? AND r.fecha BETWEEN ? AND ? AND r.estado IN (?)
     ORDER BY r.fecha, r.id`,
    [worker.id, period.inicio, period.fin, EXTRA_WORK_PAYABLE]
  )

  const horasExtra = {
    total: round2(overtime.reduce((acc, o) => acc + Number(o.monto), 0)),
    items: overtime.map(o => ({
      id: o.id, fecha: toIso(o.fecha), horas: minutesToHHMM(o.minutos), tarifa: Number(o.tarifa_aplicada),
      monto: Number(o.monto), observacion: o.observacion || ''
    }))
  }
  const trabajosExtra = {
    total: round2(extraRows.reduce((acc, e) => acc + Number(e.precio_aplicado), 0)),
    items: extraRows.map(e => ({ id: e.id, fecha: toIso(e.fecha), trabajo: e.trabajo, monto: Number(e.precio_aplicado), observacion: e.observacion || '' }))
  }

  const bruto = round2(base.importe + horasExtra.total + trabajosExtra.total)
  const pendientes = await pendingDebts(worker.id, period.fin, q, lock)
  const totalPendiente = round2(pendientes.reduce((acc, d) => acc + d.saldo, 0))
  const maximoAplicable = round2(Math.min(totalPendiente, bruto))

  let aplicado = maximoAplicable
  if (descuentoSolicitado !== undefined && descuentoSolicitado !== null && descuentoSolicitado !== '') {
    const requested = Number(descuentoSolicitado)
    if (!Number.isFinite(requested) || requested < 0 || round2(requested) !== requested) {
      throw httpError(400, 'El monto a descontar debe ser un número positivo con hasta 2 decimales', 'INVALID_DISCOUNT')
    }
    if (requested > maximoAplicable) {
      throw httpError(
        400,
        `El descuento no puede superar S/ ${maximoAplicable.toFixed(2)} (${totalPendiente > bruto ? 'el total bruto del período' : 'la deuda pendiente'}).`,
        'DISCOUNT_TOO_HIGH'
      )
    }
    aplicado = requested
  }

  return {
    periodo: period,
    trabajador,
    estado: 'PENDIENTE',
    pago: null,
    base: { ...base, horas: minutesToHHMM(base.minutos) },
    horasExtra,
    trabajosExtra,
    descuentos: { pendientes, totalPendiente, maximoAplicable, aplicado, saldoRestante: round2(totalPendiente - aplicado), detalle: [] },
    bruto,
    neto: round2(bruto - aplicado),
    errores,
    advertencias,
    puedeConfirmar: errores.length === 0
  }
}

/**
 * Confirma y registra el pago de un período. Todo ocurre en una transacción:
 * si algo falla, no queda ningún cambio a medias.
 */
export async function confirmPeriod(trabajadorId, periodoInicio, { descuento_aplicado, total_esperado, observacion }, user) {
  const expected = Number(total_esperado)
  if (!Number.isFinite(expected)) {
    throw httpError(400, 'Falta el total mostrado en pantalla (total_esperado)', 'EXPECTED_TOTAL_REQUIRED')
  }

  return withTransaction(async q => {
    // El bloqueo de la fila del trabajador serializa las confirmaciones simultáneas.
    const preview = await previewPeriod(trabajadorId, periodoInicio, { descuentoSolicitado: descuento_aplicado ?? 0 }, q, true)

    if (preview.estado === 'PAGADO') {
      throw httpError(409, `Este período ya fue pagado el ${preview.pago.fechaPago} por ${preview.pago.pagadoPor}.`, 'ALREADY_PAID')
    }
    if (!preview.puedeConfirmar) {
      throw httpError(422, preview.errores.join(' '), 'CANNOT_CONFIRM', { errores: preview.errores })
    }
    if (Math.abs(preview.neto - expected) > 0.004) {
      throw httpError(
        409,
        `Los datos del período cambiaron desde que se mostró el resumen (total actual S/ ${preview.neto.toFixed(2)}). Actualiza la pantalla y revisa antes de confirmar.`,
        'TOTAL_CHANGED',
        { neto: preview.neto }
      )
    }

    const { periodo } = preview
    const values = [
      periodo.mes, periodo.anio, periodo.frecuencia, periodo.fin, preview.base.minutos, preview.base.importe,
      preview.horasExtra.total, preview.trabajosExtra.total, preview.descuentos.aplicado, preview.neto,
      user.id, user.nombre
    ]
    const sameStart = await q(
      // Los pagos anulados se conservan aparte: volver a pagar crea un registro nuevo.
      'SELECT id, estado FROM pagos WHERE trabajador_id = ? AND periodo_inicio = ? AND anulado = 0 FOR UPDATE',
      [trabajadorId, periodo.inicio]
    )
    let pagoId
    let estadoAnterior = null
    if (sameStart[0]) {
      pagoId = sameStart[0].id
      estadoAnterior = sameStart[0].estado
      await q(
        `UPDATE pagos SET mes = ?, anio = ?, frecuencia = ?, periodo_fin = ?, horas_trabajadas_minutos = ?, pago_base = ?,
           horas_extras = ?, trabajos_extras = ?, descuentos = ?, total = ?, estado = 'PAGADO', fecha_pago = NOW(),
           pagado_por_usuario_id = ?, pagado_por_nombre = ?
         WHERE id = ?`,
        [...values, pagoId]
      )
    } else {
      const result = await q(
        `INSERT INTO pagos (mes, anio, frecuencia, periodo_fin, horas_trabajadas_minutos, pago_base, horas_extras,
           trabajos_extras, descuentos, total, pagado_por_usuario_id, pagado_por_nombre, trabajador_id, periodo_inicio,
           estado, fecha_pago)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PAGADO', NOW())`,
        [...values, trabajadorId, periodo.inicio]
      )
      pagoId = result.insertId
    }

    // Cálculos antiguos no pagados que se superponen con este período quedan anulados.
    const stale = await q(
      `SELECT id, estado, mes, anio, total FROM pagos
       WHERE trabajador_id = ? AND id <> ? AND estado NOT IN ('PAGADO', 'ANULADO')
         AND periodo_inicio <= ? AND periodo_fin >= ?`,
      [trabajadorId, pagoId, periodo.fin, periodo.inicio]
    )
    for (const s of stale) {
      await q('UPDATE pagos SET estado = "ANULADO" WHERE id = ?', [s.id])
      await q(
        `INSERT INTO historial_pagos (pago_id, trabajador_id, mes, anio, estado_anterior, estado_nuevo, monto, usuario_id, usuario_nombre, observacion)
         VALUES (?, ?, ?, ?, ?, 'ANULADO', ?, ?, ?, ?)`,
        [s.id, trabajadorId, s.mes, s.anio, s.estado, s.total, user.id, user.nombre, `Reemplazado por el pago del ${formatDmy(periodo.inicio)} – ${formatDmy(periodo.fin)}`]
      )
    }

    // Cobro de deudas: de la más antigua a la más reciente.
    let restante = preview.descuentos.aplicado
    for (const d of preview.descuentos.pendientes) {
      if (restante <= 0) break
      const monto = round2(Math.min(d.saldo, restante))
      const saldo = round2(d.saldo - monto)
      await q(
        `UPDATE descuentos SET monto_amortizado = monto_amortizado + ?, saldo_pendiente = ?, estado = ? WHERE id = ?`,
        [monto, saldo, saldo <= 0 ? 'PAGADO' : 'APLICADO', d.id]
      )
      await q('INSERT INTO pago_amortizaciones (pago_id, descuento_id, monto) VALUES (?, ?, ?)', [pagoId, d.id, monto])
      restante = round2(restante - monto)
    }

    // Lo incluido en este pago queda marcado como pagado.
    await q(
      `UPDATE horas_extras SET estado = 'PAGADA' WHERE trabajador_id = ? AND fecha BETWEEN ? AND ? AND estado = 'APROBADA'`,
      [trabajadorId, periodo.inicio, periodo.fin]
    )
    await q(
      `UPDATE registro_trabajos_extras SET estado = 'Pagado'
       WHERE trabajador_id = ? AND fecha BETWEEN ? AND ? AND estado IN ('Registrado', 'Aprobado')`,
      [trabajadorId, periodo.inicio, periodo.fin]
    )

    const rango = `${formatDmy(periodo.inicio)} – ${formatDmy(periodo.fin)}`
    await q(
      `INSERT INTO historial_pagos (pago_id, trabajador_id, mes, anio, estado_anterior, estado_nuevo, monto, usuario_id, usuario_nombre, observacion)
       VALUES (?, ?, ?, ?, ?, 'PAGADO', ?, ?, ?, ?)`,
      [pagoId, trabajadorId, periodo.mes, periodo.anio, estadoAnterior, preview.neto, user.id, user.nombre,
        String(observacion || `Pago ${periodo.frecuencia.toLowerCase()} ${rango}`).slice(0, 255)]
    )

    return previewPeriod(trabajadorId, periodoInicio, {}, q)
  })
}

/* ------------------------------------------------------------------ ANULACIÓN */

/** Pagos de un trabajador (confirmados y anulados), del más reciente al más antiguo. */
export async function listWorkerPayments(trabajadorId) {
  const rows = await query(
    `SELECT id, frecuencia, periodo_inicio, periodo_fin, pago_base, horas_extras, trabajos_extras, descuentos, total,
            DATE_FORMAT(fecha_pago, '%d/%m/%Y %H:%i') AS fecha_pago, pagado_por_nombre,
            anulado, DATE_FORMAT(anulado_at, '%d/%m/%Y %H:%i') AS anulado_at, anulado_por_nombre, motivo_anulacion
     FROM pagos
     WHERE trabajador_id = ? AND (estado = 'PAGADO' OR anulado = 1)
     ORDER BY periodo_inicio DESC, anulado ASC, id DESC`,
    [trabajadorId]
  )
  return rows.map(r => ({
    id: String(r.id),
    frecuencia: r.frecuencia,
    periodoInicio: toIso(r.periodo_inicio),
    periodoFin: toIso(r.periodo_fin),
    pagoBase: Number(r.pago_base),
    horasExtras: Number(r.horas_extras),
    trabajosExtras: Number(r.trabajos_extras),
    descuentos: Number(r.descuentos),
    total: Number(r.total),
    fechaPago: r.fecha_pago,
    pagadoPor: r.pagado_por_nombre,
    anulado: Boolean(r.anulado),
    anuladoAt: r.anulado_at,
    anuladoPor: r.anulado_por_nombre,
    motivoAnulacion: r.motivo_anulacion
  }))
}

/**
 * Anula un pago confirmado. Deshace lo que ese pago hizo:
 *  - las deudas cobradas en él vuelven a quedar pendientes;
 *  - las horas extra y trabajos extras del período vuelven a "por pagar";
 *  - el período queda libre para volver a pagarse (como un pago nuevo).
 * El pago anulado se conserva con quién, cuándo y por qué. No se puede reactivar.
 */
export async function annulPayment(pagoId, { motivo } = {}, user) {
  const reason = String(motivo ?? '').replace(/\s+/g, ' ').trim()
  if (reason.length < 5) throw httpError(400, 'Escribe el motivo de la anulación (mínimo 5 caracteres)', 'REASON_REQUIRED')

  return withTransaction(async q => {
    const [pago] = await q('SELECT * FROM pagos WHERE id = ? FOR UPDATE', [pagoId])
    if (!pago) throw httpError(404, 'Pago no encontrado', 'NOT_FOUND')
    if (pago.anulado) {
      throw httpError(409, `Este pago ya fue anulado por ${pago.anulado_por_nombre}. Un pago anulado no se puede reactivar: vuelve a generar el pago del período.`, 'ALREADY_ANNULLED')
    }
    if (pago.estado !== 'PAGADO') throw httpError(409, 'Solo se pueden anular pagos confirmados', 'NOT_PAID')

    // Si la gratificación del semestre ya se pagó, se calculó con este pago: no se puede anular.
    const semestre = Number(pago.mes) <= 6 ? 'JULIO' : 'DICIEMBRE'
    const [grati] = await q(
      "SELECT id FROM gratificaciones WHERE trabajador_id = ? AND anio = ? AND periodo = ? AND estado = 'PAGADO'",
      [pago.trabajador_id, pago.anio, semestre]
    )
    if (grati) {
      throw httpError(409, `No se puede anular: la gratificación de ${semestre === 'JULIO' ? 'julio' : 'diciembre'} ${pago.anio} ya se pagó y se calculó con este pago.`, 'GRATIFICATION_PAID')
    }

    const inicio = toIso(pago.periodo_inicio)
    const fin = toIso(pago.periodo_fin)

    // 1. Deudas cobradas en este pago: se devuelven a su saldo.
    const amortizaciones = await q('SELECT descuento_id, monto FROM pago_amortizaciones WHERE pago_id = ?', [pago.id])
    for (const a of amortizaciones) {
      await q(
        `UPDATE descuentos
         SET monto_amortizado = GREATEST(0, monto_amortizado - ?), saldo_pendiente = LEAST(monto, saldo_pendiente + ?),
             estado = IF(estado = 'PAGADO', 'APLICADO', estado)
         WHERE id = ?`,
        [a.monto, a.monto, a.descuento_id]
      )
    }

    // 2. Lo que se marcó como pagado en este período vuelve a quedar por pagar.
    await q(
      "UPDATE horas_extras SET estado = 'APROBADA' WHERE trabajador_id = ? AND fecha BETWEEN ? AND ? AND estado = 'PAGADA'",
      [pago.trabajador_id, inicio, fin]
    )
    await q(
      "UPDATE registro_trabajos_extras SET estado = 'Registrado' WHERE trabajador_id = ? AND fecha BETWEEN ? AND ? AND estado = 'Pagado'",
      [pago.trabajador_id, inicio, fin]
    )

    // 3. El pago queda anulado (se conserva como registro).
    await q(
      `UPDATE pagos SET estado = 'ANULADO', anulado = 1, anulado_at = NOW(), anulado_por_usuario_id = ?, anulado_por_nombre = ?,
         motivo_anulacion = ? WHERE id = ?`,
      [user.id ?? null, user.nombre, reason.slice(0, 255), pago.id]
    )
    await q(
      `INSERT INTO historial_pagos (pago_id, trabajador_id, mes, anio, estado_anterior, estado_nuevo, monto, usuario_id, usuario_nombre, observacion)
       VALUES (?, ?, ?, ?, 'PAGADO', 'ANULADO', ?, ?, ?, ?)`,
      [pago.id, pago.trabajador_id, pago.mes, pago.anio, pago.total, user.id ?? null, user.nombre,
        `Anulado: ${reason}`.slice(0, 255)]
    )
    return { id: String(pago.id), periodoInicio: inicio, periodoFin: fin, deudasDevueltas: amortizaciones.length }
  })
}

