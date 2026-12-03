import { query } from '../config/db.js'
import { assertPeriodNotPaid } from '../utils/lockPeriod.js'
import { httpError } from '../utils/httpError.js'
import { endOfMonth, formatDmy, round2, startOfWeek, toIso, todayLocalIso } from '../utils/payPeriods.js'
import { getRateRows, rateForDate } from './rateScheduleService.js'
import { assertNoOverlap, findOverlappingAttendance, overlapMessage } from './attendanceOverlap.js'
import { compareDay, getScheduleRows, hasScheduleBetween, scheduleOn, summarize } from './timeBalance.js'
import { toLocalString } from './zkClient.js'

function timeToMinutes(timeStr) {
  if (!timeStr) return 0
  const parts = timeStr.split(':')
  const h = parseInt(parts[0], 10) || 0
  const m = parseInt(parts[1], 10) || 0
  return h * 60 + m
}

function minutesToTimeString(totalMinutes) {
  const isNegative = totalMinutes < 0
  const absMin = Math.abs(totalMinutes)
  const h = Math.floor(absMin / 60)
  const m = absMin % 60
  return `${isNegative ? '-' : ''}${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`
}

export async function getAllAttendance(filters = {}) {
  let sql = `
    SELECT 
      a.id,
      a.trabajador_id,
      t.dni,
      CONCAT(t.nombres, ' ', t.apellidos) AS employeeName,
      DATE_FORMAT(a.fecha, '%d/%m/%Y') AS dateFormatted,
      a.fecha,
      TIME_FORMAT(a.hora_entrada, '%H:%i') AS entry,
      TIME_FORMAT(a.hora_salida, '%H:%i') AS exitTime,
      a.minutos_trabajados,
      a.observacion,
      a.estado,
      a.origen,
      EXISTS(SELECT 1 FROM pagos p WHERE p.trabajador_id = a.trabajador_id AND p.estado = 'PAGADO'
             AND a.fecha BETWEEN p.periodo_inicio AND p.periodo_fin) AS pagado
    FROM asistencias a
    JOIN trabajadores t ON a.trabajador_id = t.id
    WHERE 1=1
  `
  const params = []

  if (filters.trabajador_id) {
    sql += ` AND a.trabajador_id = ?`
    params.push(filters.trabajador_id)
  }

  if (filters.fecha) {
    sql += ` AND a.fecha = ?`
    params.push(filters.fecha)
  }

  if (filters.mes && filters.anio) {
    sql += ` AND MONTH(a.fecha) = ? AND YEAR(a.fecha) = ?`
    params.push(filters.mes, filters.anio)
  }

  sql += ` ORDER BY a.fecha DESC, a.hora_entrada DESC`

  const rows = await query(sql, params)

  return rows.map(r => {
    const hours = minutesToTimeString(r.minutos_trabajados)
    return {
      id: String(r.id),
      employeeId: String(r.trabajador_id),
      dni: r.dni,
      employee: r.employeeName,
      date: r.dateFormatted,
      rawDate: r.fecha,
      entry: r.entry || '—',
      exit: r.exitTime || '—',
      hours,
      minutes: r.minutos_trabajados,
      decimalHours: Number((r.minutos_trabajados / 60).toFixed(3)),
      observation: r.observacion || '',
      status: r.estado,
      origin: r.origen || 'MANUAL',
      // Pertenece a un período pagado: no se puede editar ni eliminar.
      locked: Boolean(r.pagado)
    }
  })
}

/**
 * La fecha debe estar dentro de su relación laboral: desde su ingreso y, si fue dado
 * de baja, hasta su fecha de salida. Fuera de ese rango las horas nunca entrarían en
 * ningún pago. Un trabajador de baja sí puede recibir correcciones de sus días trabajados.
 */
function employmentProblem(worker, fecha) {
  const ingreso = worker.fecha_ingreso ? toIso(worker.fecha_ingreso) : null
  const salida = worker.fecha_salida ? toIso(worker.fecha_salida) : null
  const dmy = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
  if (ingreso && fecha < ingreso) return `es anterior a su fecha de ingreso (${dmy(ingreso)})`
  if (salida && fecha > salida) return `es posterior a su baja (${dmy(salida)})`
  if (!salida && worker.estado !== 'Activo') return 'el trabajador está dado de baja'
  return null
}

async function assertWithinEmployment(trabajadorId, fecha) {
  const [worker] = await query('SELECT estado, fecha_ingreso, fecha_salida FROM trabajadores WHERE id = ? LIMIT 1', [trabajadorId])
  if (!worker) throw httpError(404, 'Trabajador no encontrado', 'NOT_FOUND')
  const problem = employmentProblem(worker, String(fecha).slice(0, 10))
  if (problem) throw httpError(409, `No se puede registrar el ${formatDmy(String(fecha).slice(0, 10))}: ${problem}.`, 'OUTSIDE_EMPLOYMENT')
}

export async function registerAttendance({ trabajador_id, fecha, hora_entrada, hora_salida, observacion }) {
  const { minutos: workedMinutes, estado } = shiftFromTimes(fecha, hora_entrada, hora_salida || null)
  await assertWithinEmployment(trabajador_id, fecha)
  await assertPeriodNotPaid(trabajador_id, fecha)
  await assertNoOverlap(trabajador_id, fecha, hora_entrada, hora_salida)

  const result = await query(
    `INSERT INTO asistencias 
      (trabajador_id, fecha, hora_entrada, hora_salida, minutos_trabajados, observacion, estado) 
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [trabajador_id, fecha, hora_entrada, hora_salida || null, workedMinutes, observacion || null, estado]
  )

  // Si hubo tiempo incompleto o excedente, registrar movimiento en control de tiempo
  const expectedMinutes = 480 // Jornada estándar de 8 horas
  if (hora_salida && workedMinutes < expectedMinutes) {
    const pendingMinutes = workedMinutes - expectedMinutes // Negativo
    const lastBalanceRows = await query(
      'SELECT saldo_resultante FROM control_tiempo WHERE trabajador_id = ? ORDER BY id DESC LIMIT 1',
      [trabajador_id]
    )
    const prevBalance = lastBalanceRows.length > 0 ? lastBalanceRows[0].saldo_resultante : 0
    const newBalance = prevBalance + pendingMinutes

    await query(
      `INSERT INTO control_tiempo (trabajador_id, fecha, tipo_movimiento, minutos, saldo_resultante, descripcion) 
       VALUES (?, ?, 'PENDIENTE', ?, ?, ?)`,
      [trabajador_id, fecha, pendingMinutes, newBalance, `Jornada incompleta: ${minutesToTimeString(Math.abs(pendingMinutes))} min pendientes`]
    )
  }

  return { id: result.insertId, trabajador_id, fecha, workedMinutes, estado }
}

export async function getAttendanceMonthSummary(mes = 1, anio = 2026, trabajador_id = null) {
  let sql = `
    SELECT 
      SUM(a.minutos_trabajados) AS total_minutos,
      COUNT(DISTINCT a.fecha) AS total_dias
    FROM asistencias a
    WHERE MONTH(a.fecha) = ? AND YEAR(a.fecha) = ?
  `
  const params = [mes, anio]

  if (trabajador_id) {
    sql += ` AND a.trabajador_id = ?`
    params.push(trabajador_id)
  }

  const rows = await query(sql, params)
  const totalMinutos = rows[0]?.total_minutos || 0
  const totalDias = rows[0]?.total_dias || 0

  const totalHorasString = minutesToTimeString(totalMinutos)
  const horaDecimal = Number((totalMinutos / 60).toFixed(3))

  return {
    mes,
    anio,
    totalMinutos,
    totalHorasString,
    horaDecimal,
    totalDias
  }
}

export async function getAttendanceTimesheet({ trabajador_id, mes = null, anio = 2026 }) {
  const workers = await query(
    `SELECT t.id, t.dni, t.nombres, t.apellidos, CONCAT(t.nombres, ' ', t.apellidos) AS name, t.cargo, t.tipo_pago, t.fecha_ingreso, t.fecha_salida,
      (SELECT hs.sueldo FROM historial_sueldos hs WHERE hs.trabajador_id = t.id AND hs.fecha_fin IS NULL ORDER BY hs.fecha_inicio DESC LIMIT 1) AS currentSalary,
      (SELECT tf.tarifa_por_hora FROM tarifas tf WHERE tf.trabajador_id = t.id AND tf.fecha_fin IS NULL ORDER BY tf.fecha_inicio DESC LIMIT 1) AS currentRate
     FROM trabajadores t WHERE t.id = ?`,
    [trabajador_id]
  )

  if (!workers || workers.length === 0) {
    throw new Error('Trabajador no encontrado')
  }

  const worker = workers[0]
  // Sin montos de respaldo: si falta una tarifa o un sueldo, el día/mes queda sin importe y se informa.
  const rateRows = worker.tipo_pago === 'POR_HORAS' ? await getRateRows(worker.id) : []
  const salaryRows = await query(
    'SELECT sueldo, fecha_inicio, fecha_fin FROM historial_sueldos WHERE trabajador_id = ? ORDER BY fecha_inicio DESC, id DESC',
    [worker.id]
  )
  const salaryFor = (inicio, fin) => {
    const row = salaryRows.find(s => toIso(s.fecha_inicio) <= fin && (!s.fecha_fin || toIso(s.fecha_fin) >= inicio))
    return row ? Number(row.sueldo) : null
  }
  const today = todayLocalIso()
  const rate = rateForDate(rateRows, today)?.tarifa ?? null
  const salary = worker.currentSalary != null ? Number(worker.currentSalary) : null
  const paidPeriods = (await query(
    `SELECT periodo_inicio, periodo_fin FROM pagos
     WHERE trabajador_id = ? AND estado = 'PAGADO' AND periodo_inicio <= ? AND periodo_fin >= ?`,
    [worker.id, `${anio}-12-31`, `${anio}-01-01`]
  )).map(p => ({ inicio: toIso(p.periodo_inicio), fin: toIso(p.periodo_fin) }))
  const isDayLocked = iso => paidPeriods.some(p => p.inicio <= iso && iso <= p.fin)

  let sql = `
    SELECT 
      a.id,
      a.fecha,
      TIME_FORMAT(a.hora_entrada, '%H:%i') AS entry,
      TIME_FORMAT(a.hora_salida, '%H:%i') AS exitTime,
      a.minutos_trabajados,
      a.tarifa_hora,
      a.observacion,
      a.estado
    FROM asistencias a
    WHERE a.trabajador_id = ? AND YEAR(a.fecha) = ?
  `
  const params = [trabajador_id, anio]

  if (mes && mes !== 'ALL' && mes !== 'all') {
    sql += ` AND MONTH(a.fecha) = ?`
    params.push(parseInt(mes, 10))
  }

  sql += ` ORDER BY a.fecha ASC, a.hora_entrada ASC`

  const rows = await query(sql, params)

  // Sueldo fijo con horario: los días de trabajo sin marcación se muestran como falta,
  // y cada día se compara con el horario (saldo de tiempo, solo informativo).
  const isFixed = worker.tipo_pago === 'SUELDO_FIJO'
  const scheduleRows = isFixed ? await getScheduleRows(worker.id) : []
  const hasSchedule = isFixed && hasScheduleBetween(scheduleRows, `${anio}-01-01`, `${anio}-12-31`)
  const nextDay = iso => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10) }
  if (hasSchedule) {
    const marked = new Set(rows.map(r => toIso(r.fecha)))
    const todayLocal = toLocalString(new Date()).slice(0, 10)
    const ingreso = toIso(worker.fecha_ingreso)
    const salida = worker.fecha_salida ? toIso(worker.fecha_salida) : null
    const monthFilter = mes && mes !== 'ALL' && mes !== 'all' ? parseInt(mes, 10) : null
    let from = monthFilter ? `${anio}-${String(monthFilter).padStart(2, '0')}-01` : `${anio}-01-01`
    const to = monthFilter ? endOfMonth(from) : `${anio}-12-31`
    if (ingreso > from) from = ingreso
    // Hoy todavía no cuenta como falta: el día no terminó.
    for (let iso = from; iso <= to && iso < todayLocal && (!salida || iso <= salida); iso = nextDay(iso)) {
      if (!marked.has(iso) && scheduleOn(scheduleRows, iso)) {
        rows.push({ id: `falta-${iso}`, fecha: iso, entry: null, exitTime: null, minutos_trabajados: 0, tarifa_hora: null, observacion: null, estado: 'Falta', falta: true })
      }
    }
    rows.sort((a, b) => (toIso(a.fecha) + (a.entry || '')).localeCompare(toIso(b.fecha) + (b.entry || '')))
  }
  // Comparación de cada fecha con su horario (se muestra en la primera fila del día).
  const timeByDate = new Map()
  if (hasSchedule) {
    const byDate = new Map()
    for (const r of rows) {
      const iso = toIso(r.fecha)
      if (!byDate.has(iso)) byDate.set(iso, [])
      if (!r.falta) byDate.get(iso).push({ entry: r.entry, exitTime: r.exitTime, minutos: Number(r.minutos_trabajados) || 0 })
    }
    for (const [iso, shifts] of byDate) timeByDate.set(iso, compareDay(scheduleOn(scheduleRows, iso), shifts))
  }

  const monthNames = [
    'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
    'JULIO', 'AGOSTO', 'SETIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'
  ]
  const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']

  const monthsMap = new Map()

  for (const r of rows) {
    // Normalizar fecha YYYY-MM-DD
    const dateStr = typeof r.fecha === 'string' ? r.fecha.slice(0, 10) : r.fecha.toISOString().slice(0, 10)
    const [yearStr, monthStr, dayStr] = dateStr.split('-')
    const monthNum = parseInt(monthStr, 10)
    const dayNum = parseInt(dayStr, 10)
    const localDate = new Date(parseInt(yearStr, 10), monthNum - 1, dayNum)

    if (!monthsMap.has(monthNum)) {
      monthsMap.set(monthNum, {
        mes: monthNum,
        mesNombre: monthNames[monthNum - 1],
        anio: parseInt(yearStr, 10),
        weeks: []
      })
    }

    const monthObj = monthsMap.get(monthNum)
    const dayOfWeek = localDate.getDay() // 0 = Domingo, 1 = Lunes...
    const weekKey = startOfWeek(dateStr)

    let weekObj = monthObj.weeks.find(w => w.weekKey === weekKey)
    if (!weekObj) {
      weekObj = {
        weekKey,
        weekNumber: monthObj.weeks.length + 1,
        weekLabel: `Semana ${monthObj.weeks.length + 1}`,
        days: []
      }
      monthObj.weeks.push(weekObj)
    }

    const formattedDailyHours = minutesToTimeString(r.minutos_trabajados)
    const dayName = dayNames[dayOfWeek]
    const fechaDisplay = `${dayStr}/${monthStr}`
    const dayRate = r.tarifa_hora != null ? Number(r.tarifa_hora) : (rateForDate(rateRows, dateStr)?.tarifa ?? null)
    const pagoDia = dayRate != null ? round2((r.minutos_trabajados / 60) * dayRate) : null

    const tiempo = timeByDate.get(dateStr)
    const firstOfDay = !weekObj.days.some(x => x.fecha === dateStr)

    weekObj.days.push({
      id: r.id,
      falta: Boolean(r.falta),
      tiempo: firstOfDay && tiempo ? { minutos: tiempo.minutos, tipo: tiempo.tipo, detalle: tiempo.detalle } : null,
      llegada_tarde: firstOfDay && Boolean(tiempo?.partes?.tarde),
      salida_temprano: firstOfDay && Boolean(tiempo?.partes?.antes),
      fecha: dateStr,
      fechaDisplay,
      dayName,
      hora_entrada: r.entry || '—',
      hora_salida: r.exitTime || '—',
      minutos_trabajados: r.minutos_trabajados,
      total_hora_dia: formattedDailyHours,
      tarifa_por_hora: dayRate,
      pago_dia: pagoDia,
      sin_tarifa: worker.tipo_pago === 'POR_HORAS' && dayRate == null,
      locked: isDayLocked(dateStr),
      observacion: r.observacion,
      estado: r.estado
    })
  }

  const monthsResult = Array.from(monthsMap.values()).map(m => {
    let monthMinutes = 0
    const allDays = m.weeks.flatMap(w => w.days)
    // Pagado = todos sus días registrados están dentro de períodos pagados (sirve para semanales y mensuales).
    const isPaid = allDays.length > 0 && allDays.every(d => d.locked)
    const isPartiallyPaid = !isPaid && allDays.some(d => d.locked)
    const monthStart = `${m.anio}-${String(m.mes).padStart(2, '0')}-01`
    const monthSalary = salaryFor(monthStart, endOfMonth(monthStart))

    const computedWeeks = m.weeks.map(w => {
      const weekMinutes = w.days.reduce((acc, d) => acc + (d.minutos_trabajados || 0), 0)
      const weekPago = Number(w.days.reduce((acc, d) => acc + (d.pago_dia || 0), 0).toFixed(2))
      const weekTiempo = w.days.reduce((acc, d) => acc + (d.tiempo?.minutos || 0), 0)
      monthMinutes += weekMinutes
      return {
        ...w,
        totalMinutos: weekMinutes,
        total_hora_semana: minutesToTimeString(weekMinutes),
        totalHorasDecimal: Number((weekMinutes / 60).toFixed(2)),
        pago_semana: weekPago,
        tiempo_semana: hasSchedule ? weekTiempo : null
      }
    })

    const totalHorasDecimal = Number((monthMinutes / 60).toFixed(2))
    const totalPagoHoras = worker.tipo_pago === 'SUELDO_FIJO'
      ? (monthSalary ?? 0)
      : round2(computedWeeks.reduce((acc, w) => acc + (w.pago_semana || 0), 0))

    return {
      mes: m.mes,
      mesNombre: m.mesNombre,
      anio: m.anio,
      isPaid,
      isLocked: isPaid,
      isPartiallyPaid,
      diasSinTarifa: allDays.filter(d => d.sin_tarifa).length,
      sinSueldo: worker.tipo_pago === 'SUELDO_FIJO' && monthSalary == null,
      weeks: computedWeeks,
      totalMinutos: monthMinutes,
      total_hora_mes: minutesToTimeString(monthMinutes),
      totalHorasDecimal,
      tarifa_por_hora: rate,
      sueldo_fijo: monthSalary,
      tipo_pago: worker.tipo_pago,
      pago_total_mes: totalPagoHoras,
      marcaciones: allDays.filter(d => !d.falta).length,
      tiempo: hasSchedule ? summarize([...new Set(allDays.map(d => d.fecha))].map(iso => timeByDate.get(iso))) : null
    }
  })

  // Saldo acumulado: lo que debe de un mes se puede recuperar el siguiente.
  let saldoAcumulado = 0
  for (const m of [...monthsResult].sort((x, y) => x.mes - y.mes)) {
    if (!m.tiempo) continue
    saldoAcumulado += m.tiempo.saldo
    m.tiempo.acumulado = saldoAcumulado
  }

  const granTotalMinutos = monthsResult.reduce((acc, m) => acc + m.totalMinutos, 0)
  const granTotalHorasString = minutesToTimeString(granTotalMinutos)
  const granTotalDecimal = Number((granTotalMinutos / 60).toFixed(2))
  const granTotalPago = monthsResult.reduce((acc, m) => acc + m.pago_total_mes, 0)

  return {
    worker: {
      id: String(worker.id),
      dni: worker.dni,
      name: worker.name,
      cargo: worker.cargo,
      tipo_pago: worker.tipo_pago,
      rate,
      salary,
      tieneHorario: hasSchedule
    },
    filterMes: mes,
    filterAnio: anio,
    months: monthsResult,
    summary: {
      totalMinutos: granTotalMinutos,
      totalHorasString: granTotalHorasString,
      totalHorasDecimal: granTotalDecimal,
      totalPago: granTotalPago
    }
  }
}

/**
 * Importación masiva de asistencias desde archivo Excel/CSV
 */
export async function bulkImportAttendance(records = []) {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('No se enviaron registros válidos para importar.')
  }

  // Pre-cargar trabajadores para búsqueda rápida por DNI
  const workers = await query("SELECT id, dni, CONCAT(nombres, ' ', apellidos) AS name, estado, fecha_ingreso, fecha_salida FROM trabajadores")
  const workerByDni = new Map(workers.map(w => [String(w.dni).trim(), w]))

  let imported = 0
  const errors = []

  for (let i = 0; i < records.length; i++) {
    const r = records[i]
    const dniStr = String(r.dni || '').trim()
    const worker = workerByDni.get(dniStr)

    if (!worker) {
      errors.push({ fila: r.fila ?? i + 1, dni: dniStr, fecha: r.fecha ?? null, hora_entrada: r.hora_entrada ?? null, hora_salida: r.hora_salida ?? null, error: `DNI ${dniStr} no existe en la base de datos` })
      continue
    }

    const fecha = r.fecha ? String(r.fecha).trim() : null
    const horaEntrada = r.hora_entrada ? String(r.hora_entrada).trim() : null
    const horaSalida = r.hora_salida ? String(r.hora_salida).trim() : null
    const observacion = r.observacion ? String(r.observacion).trim() : null
    const fila = { fila: r.fila ?? i + 1, dni: dniStr, fecha, hora_entrada: horaEntrada, hora_salida: horaSalida }

    if (!fecha || !horaEntrada) {
      errors.push({ ...fila, error: 'Faltan fecha u hora de entrada requeridas' })
      continue
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) {
      errors.push({ ...fila, error: 'Fecha inválida (formato AAAA-MM-DD)' })
      continue
    }
    const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/
    if (!TIME_RE.test(horaEntrada) || (horaSalida && !TIME_RE.test(horaSalida))) {
      errors.push({ ...fila, error: 'Hora inválida (formato HH:MM, de 00:00 a 23:59)' })
      continue
    }
    if (fecha > toLocalString(new Date()).slice(0, 10)) {
      errors.push({ ...fila, error: 'La fecha es futura' })
      continue
    }
    const outside = employmentProblem(worker, fecha)
    if (outside) {
      errors.push({ ...fila, error: `La fecha ${outside}` })
      continue
    }
    if (horaSalida) {
      const span = (timeToMinutes(horaSalida) - timeToMinutes(horaEntrada) + 1440) % 1440
      if (span === 0) {
        errors.push({ ...fila, error: 'La entrada y la salida son iguales' })
        continue
      }
      if (span > 16 * 60) {
        errors.push({ ...fila, error: `Turno de ${Math.floor(span / 60)} h: revisa las horas (máximo 16 h)` })
        continue
      }
    }

    try {
      await assertPeriodNotPaid(worker.id, fecha)
    } catch (error) {
      errors.push({ ...fila, error: error.message })
      continue
    }

    // Nunca sobrescribe: si se cruza con una asistencia existente (o con una fila
    // anterior del mismo archivo, que ya se guardó), la fila queda pendiente.
    const overlapping = await findOverlappingAttendance(worker.id, fecha, horaEntrada, horaSalida)
    if (overlapping) {
      errors.push({ ...fila, error: overlapMessage(overlapping), code: 'ATTENDANCE_OVERLAP' })
      continue
    }

    const inMin = timeToMinutes(horaEntrada)
    let workedMinutes = 0
    let estado = 'Incompleta'

    if (horaSalida) {
      const outMin = timeToMinutes(horaSalida)
      workedMinutes = outMin >= inMin ? (outMin - inMin) : ((24 * 60 - inMin) + outMin)
      estado = workedMinutes >= 420 ? 'Completa' : 'Revisar'
    }

    await query(
      `INSERT INTO asistencias
        (trabajador_id, fecha, hora_entrada, hora_salida, minutos_trabajados, observacion, estado, origen)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'IMPORTACION')`,
      [worker.id, fecha, horaEntrada, horaSalida || null, workedMinutes, observacion, estado]
    )
    imported++
  }

  return {
    success: true,
    totalReceived: records.length,
    imported,
    failed: errors.length,
    errors
  }
}

/**
 * Actualiza la tarifa por hora específica de una asistencia/día individual
 */
export async function updateDayRate(id, tarifa_hora) {
  const newRate = Number(tarifa_hora)
  if (!Number.isFinite(newRate) || newRate <= 0 || newRate > 1000) {
    throw httpError(400, 'Tarifa por hora inválida', 'INVALID_RATE')
  }
  const attRows = await query('SELECT trabajador_id, fecha FROM asistencias WHERE id = ?', [id])
  if (attRows.length === 0) throw httpError(404, 'Asistencia no encontrada', 'NOT_FOUND')
  await assertPeriodNotPaid(attRows[0].trabajador_id, attRows[0].fecha)
  await query('UPDATE asistencias SET tarifa_hora = ? WHERE id = ?', [newRate, id])
  return { success: true, id, tarifa_hora: newRate }
}

/* ------------------------------------------------------------------ CORRECCIONES A MANO */

const TIME_RE = /^([01]?\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/
const MAX_SHIFT_MINUTES = 16 * 60

/** Valida un turno y calcula sus minutos y estado (igual que al registrar). */
function shiftFromTimes(fecha, horaEntrada, horaSalida) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha || '')) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) {
    throw httpError(400, 'Indica una fecha válida', 'INVALID_DATE')
  }
  if (fecha > toLocalString(new Date()).slice(0, 10)) throw httpError(400, 'La fecha es futura', 'FUTURE_DATE')
  if (!TIME_RE.test(String(horaEntrada || ''))) throw httpError(400, 'Indica la hora de entrada (HH:MM)', 'INVALID_TIME')
  if (horaSalida && !TIME_RE.test(String(horaSalida))) throw httpError(400, 'La hora de salida no es válida (HH:MM)', 'INVALID_TIME')
  let minutos = 0
  if (horaSalida) {
    minutos = (timeToMinutes(horaSalida) - timeToMinutes(horaEntrada) + 1440) % 1440
    if (minutos === 0) throw httpError(400, 'La entrada y la salida son iguales', 'INVALID_TIME')
    if (minutos > MAX_SHIFT_MINUTES) throw httpError(400, `El turno duraría ${Math.floor(minutos / 60)} h: revisa las horas (máximo 16 h)`, 'SHIFT_TOO_LONG')
  }
  const estado = !horaSalida ? 'Incompleta' : minutos < 420 ? 'Revisar' : 'Completa'
  return { minutos, estado }
}

function cleanReason(motivo) {
  const reason = String(motivo ?? '').replace(/\s+/g, ' ').trim()
  if (reason.length < 5) throw httpError(400, 'Escribe el motivo del cambio (mínimo 5 caracteres)', 'REASON_REQUIRED')
  return reason.slice(0, 200)
}

const describeRow = r => `${toIso(r.fecha)} ${String(r.hora_entrada).slice(0, 5)}–${r.hora_salida ? String(r.hora_salida).slice(0, 5) : 'sin salida'}`

/**
 * Corrige una asistencia (p. ej. completar la salida que olvidó marcar). Queda como
 * corrección manual: si después llega la marcación del reloj de ese turno, no la pisa.
 */
export async function updateAttendance(id, { fecha, hora_entrada, hora_salida, observacion, motivo } = {}, user = {}) {
  const reason = cleanReason(motivo)
  const [row] = await query('SELECT * FROM asistencias WHERE id = ?', [id])
  if (!row) throw httpError(404, 'Asistencia no encontrada', 'NOT_FOUND')
  const newDate = fecha || toIso(row.fecha)
  const entrada = hora_entrada || String(row.hora_entrada).slice(0, 5)
  const salida = hora_salida === undefined ? (row.hora_salida ? String(row.hora_salida).slice(0, 5) : null) : (hora_salida || null)

  await assertPeriodNotPaid(row.trabajador_id, toIso(row.fecha))
  if (newDate !== toIso(row.fecha)) {
    await assertWithinEmployment(row.trabajador_id, newDate)
    await assertPeriodNotPaid(row.trabajador_id, newDate)
  }
  const { minutos, estado } = shiftFromTimes(newDate, entrada, salida)
  await assertNoOverlap(row.trabajador_id, newDate, entrada, salida, { excludeId: row.id })

  const obs = observacion === undefined ? row.observacion : (String(observacion).trim() || null)
  await query(
    `UPDATE asistencias SET fecha = ?, hora_entrada = ?, hora_salida = ?, minutos_trabajados = ?, estado = ?, observacion = ?, origen = 'MANUAL'
     WHERE id = ?`,
    [newDate, entrada, salida, minutos, estado, obs, row.id]
  )
  await query(
    `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
     VALUES ('asistencias', ?, 'Corrección de asistencia', ?, ?, ?)`,
    [row.id, describeRow(row), `${newDate} ${entrada}–${salida || 'sin salida'} · Motivo: ${reason}`.slice(0, 255), user.nombre || 'Sistema']
  )
  return { id: String(row.id), fecha: newDate, entrada, salida, minutos, estado }
}

/** Elimina una asistencia registrada por error. Queda en la auditoría con el motivo. */
export async function deleteAttendance(id, { motivo } = {}, user = {}) {
  const reason = cleanReason(motivo)
  const [row] = await query('SELECT * FROM asistencias WHERE id = ?', [id])
  if (!row) throw httpError(404, 'Asistencia no encontrada', 'NOT_FOUND')
  await assertPeriodNotPaid(row.trabajador_id, toIso(row.fecha))
  // Si vino del reloj, sus marcaciones quedan observadas para que no se vuelva a crear sola.
  await query(
    `UPDATE marcaciones_biometrico SET observacion = ?, asistencia_id = NULL WHERE asistencia_id = ?`,
    ['La asistencia de este turno fue eliminada a mano', row.id]
  ).catch(() => {})
  await query('DELETE FROM asistencias WHERE id = ?', [row.id])
  await query(
    `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
     VALUES ('asistencias', ?, 'Eliminación de asistencia', ?, ?, ?)`,
    [row.id, describeRow(row), `Eliminada · Motivo: ${reason}`.slice(0, 255), user.nombre || 'Sistema']
  )
  return { id: String(row.id) }
}

