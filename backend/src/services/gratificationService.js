import { query } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { numberToWordsEs } from '../utils/numberToWords.js'
import { todayLocalIso, toIso } from '../utils/payPeriods.js'
import { getRateRows, rateForDate } from './rateScheduleService.js'

const PERIODOS = ['JULIO', 'DICIEMBRE']

/** Valida año y semestre (por defecto, el año en curso). */
export function normalizeGratificationArgs(anio, periodo) {
  const year = anio === undefined || anio === null || anio === '' ? Number(todayLocalIso().slice(0, 4)) : Number(anio)
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw httpError(400, 'Año inválido', 'INVALID_YEAR')
  const per = String(periodo || 'JULIO').toUpperCase()
  if (!PERIODOS.includes(per)) throw httpError(400, 'El semestre debe ser JULIO o DICIEMBRE', 'INVALID_PERIOD')
  return { anio: year, periodo: per }
}

const MONTH_NAMES = [
  'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
  'JULIO', 'AGOSTO', 'SETIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'
]

export async function calculateWorkerGratification(trabajador_id, anioArg, periodoArg) {
  const { anio, periodo } = normalizeGratificationArgs(anioArg, periodoArg)
  const months = periodo === 'JULIO' ? [1, 2, 3, 4, 5, 6] : [7, 8, 9, 10, 11, 12]

  const workers = await query('SELECT * FROM trabajadores WHERE id = ?', [trabajador_id])
  if (workers.length === 0) throw httpError(404, 'Trabajador no encontrado', 'NOT_FOUND')
  const worker = workers[0]

  // Una gratificación pagada queda congelada: su recibo ya se entregó.
  const [paidHeader] = await query(
    "SELECT id, total, estado FROM gratificaciones WHERE trabajador_id = ? AND anio = ? AND periodo = ? AND estado = 'PAGADO'",
    [trabajador_id, anio, periodo]
  )
  if (paidHeader) {
    const details = await query(
      'SELECT mes, pago_base_mes, horas_trabajadas, gratificacion_mes FROM detalle_gratificacion WHERE gratificacion_id = ? ORDER BY id ASC',
      [paidHeader.id]
    )
    return {
      id: String(paidHeader.id), workerId: String(trabajador_id), worker: `${worker.nombres} ${worker.apellidos}`, anio, periodo,
      total: Number(paidHeader.total), status: 'PAGADO',
      details: details.map(d => ({ ...d, pago_base_mes: Number(d.pago_base_mes), gratificacion_mes: Number(d.gratificacion_mes) }))
    }
  }
  const rateRows = worker.tipo_pago === 'POR_HORAS' ? await getRateRows(worker.id) : []

  let totalGratification = 0
  let semesterBase = 0
  const detailRows = []

  for (const m of months) {
    const monthName = MONTH_NAMES[m - 1]

    // Usar únicamente información real del mes. Nunca completar meses faltantes
    // con horas o remuneraciones referenciales.
    // Con pago semanal hay varios pagos por mes: se suman (cada período cuenta en el mes en que termina).
    const paymentRows = (await query(
      `SELECT COALESCE(SUM(pago_base), 0) AS pago_base, COALESCE(SUM(horas_trabajadas_minutos), 0) AS horas_trabajadas_minutos,
              COUNT(*) AS n
       FROM pagos WHERE trabajador_id = ? AND mes = ? AND anio = ? AND estado = 'PAGADO'`,
      [trabajador_id, m, anio]
    )).filter(r => Number(r.n) > 0)

    // Mes aún sin pago: se estima con las mismas reglas que la liquidación
    // (toda asistencia con salida, a la tarifa de ese día).
    const attendance = await query(
      `SELECT fecha, minutos_trabajados, tarifa_hora FROM asistencias
       WHERE trabajador_id = ? AND MONTH(fecha) = ? AND YEAR(fecha) = ?
         AND hora_salida IS NOT NULL AND minutos_trabajados > 0`,
      [trabajador_id, m, anio]
    )
    const workedMinutes = attendance.reduce((acc, a) => acc + Number(a.minutos_trabajados), 0)
    const estimatedPay = attendance.reduce((acc, a) => {
      const tarifa = a.tarifa_hora != null ? Number(a.tarifa_hora) : (rateForDate(rateRows, toIso(a.fecha))?.tarifa ?? 0)
      return acc + Math.round((Number(a.minutos_trabajados) / 60) * tarifa * 100) / 100
    }, 0)
    let baseMonth = 0
    let hoursStr = `${Math.floor(workedMinutes / 60).toString().padStart(2, '0')}:${(workedMinutes % 60).toString().padStart(2, '0')}`

    if (paymentRows.length > 0) {
      baseMonth = Number(paymentRows[0].pago_base)
      const min = paymentRows[0].horas_trabajadas_minutos || 0
      hoursStr = `${Math.floor(min / 60).toString().padStart(2, '0')}:${(min % 60).toString().padStart(2, '0')}`
    } else if (workedMinutes > 0 && worker.tipo_pago === 'POR_HORAS') {
      baseMonth = Math.round(estimatedPay * 100) / 100
    } else if (workedMinutes > 0 && worker.tipo_pago === 'SUELDO_FIJO') {
      const salaryRows = await query(
        `SELECT sueldo FROM historial_sueldos
         WHERE trabajador_id = ?
           AND fecha_inicio <= LAST_DAY(?)
           AND (fecha_fin IS NULL OR fecha_fin >= ?)
         ORDER BY fecha_inicio DESC LIMIT 1`,
        [trabajador_id, `${anio}-${String(m).padStart(2, '0')}-01`, `${anio}-${String(m).padStart(2, '0')}-01`]
      )
      baseMonth = Number(salaryRows[0]?.sueldo || 0)
    }

    // La sexta parte de cada mes se muestra como referencia (redondeada a céntimos).
    const gratMonth = Number((baseMonth / 6).toFixed(2))
    semesterBase += baseMonth

    detailRows.push({
      mes: monthName,
      pago_base_mes: baseMonth,
      horas_trabajadas: hoursStr,
      gratificacion_mes: gratMonth
    })
  }

  // El total se calcula una sola vez: (lo ganado en el semestre) ÷ 6. Si se sumaran las
  // sextas partes ya redondeadas, se acumularían céntimos de más o de menos.
  totalGratification = Math.round((semesterBase / 6) * 100) / 100

  // Guardar cabecera de gratificación
  await query(
    `INSERT INTO gratificaciones (trabajador_id, anio, periodo, total, estado) 
     VALUES (?, ?, ?, ?, 'CALCULADO') 
     ON DUPLICATE KEY UPDATE total = VALUES(total)`,
    [trabajador_id, anio, periodo, totalGratification]
  )

  const headerRows = await query(
    'SELECT id, estado FROM gratificaciones WHERE trabajador_id = ? AND anio = ? AND periodo = ?',
    [trabajador_id, anio, periodo]
  )
  const gratId = headerRows[0].id

  // Guardar detalle mensual
  await query('DELETE FROM detalle_gratificacion WHERE gratificacion_id = ?', [gratId])
  for (const row of detailRows) {
    await query(
      `INSERT INTO detalle_gratificacion (gratificacion_id, mes, pago_base_mes, horas_trabajadas, gratificacion_mes) 
       VALUES (?, ?, ?, ?, ?)`,
      [gratId, row.mes, row.pago_base_mes, row.horas_trabajadas, row.gratificacion_mes]
    )
  }

  return {
    id: String(gratId),
    workerId: String(trabajador_id),
    worker: `${worker.nombres} ${worker.apellidos}`,
    anio,
    periodo,
    total: totalGratification,
    status: headerRows[0].estado,
    details: detailRows
  }
}

export async function getWorkerGratification(trabajador_id, anioArg, periodoArg) {
  const { anio, periodo } = normalizeGratificationArgs(anioArg, periodoArg)
  const workers = await query(
    `SELECT t.id, t.dni, t.nombres, t.apellidos, CONCAT(t.nombres, ' ', t.apellidos) AS name, t.cargo, t.tipo_pago,
      (SELECT hs.sueldo FROM historial_sueldos hs WHERE hs.trabajador_id = t.id AND hs.fecha_fin IS NULL ORDER BY hs.fecha_inicio DESC LIMIT 1) AS currentSalary,
      (SELECT tf.tarifa_por_hora FROM tarifas tf WHERE tf.trabajador_id = t.id AND tf.fecha_fin IS NULL ORDER BY tf.fecha_inicio DESC LIMIT 1) AS currentRate
     FROM trabajadores t WHERE t.id = ?`,
    [trabajador_id]
  )

  if (!workers || workers.length === 0) throw httpError(404, 'Trabajador no encontrado', 'NOT_FOUND')
  const worker = workers[0]

  const gratHeaders = await query(
    'SELECT id, total, estado FROM gratificaciones WHERE trabajador_id = ? AND anio = ? AND periodo = ?',
    [trabajador_id, anio, periodo]
  )

  // Los cálculos no pagados deben reflejar siempre las asistencias vigentes.
  // Un periodo pagado queda congelado para preservar el comprobante histórico.
  let gratId
  let total
  let estado
  if (gratHeaders.length > 0 && gratHeaders[0].estado === 'PAGADO') {
    gratId = gratHeaders[0].id
    total = Number(gratHeaders[0].total)
    estado = gratHeaders[0].estado
  } else {
    const calculated = await calculateWorkerGratification(trabajador_id, anio, periodo)
    gratId = calculated.id
    total = calculated.total
    estado = calculated.status
  }

  const details = await query(
    'SELECT mes, tarifa_hora, pago_base_mes, horas_trabajadas, gratificacion_mes FROM detalle_gratificacion WHERE gratificacion_id = ? ORDER BY id ASC',
    [gratId]
  )

  const rows = details.map(d => ({
    mes: d.mes,
    tarifa_hora: Number(d.tarifa_hora || worker.currentRate || 6.00),
    horas_trabajadas: d.horas_trabajadas,
    pago_base_mes: Number(d.pago_base_mes),
    gratificacion_mes: Number(d.gratificacion_mes)
  }))

  const roundedTotal = Math.round(total)

  return {
    worker: {
      id: String(worker.id),
      dni: worker.dni,
      name: worker.name,
      cargo: worker.cargo,
      tipo_pago: worker.tipo_pago
    },
    anio,
    periodo,
    periodoLabel: periodo === 'JULIO' ? 'ENERO A JUNIO' : 'JULIO A DICIEMBRE',
    total,
    roundedTotal,
    estado,
    receiptText: `He recibido como pago por gratificación de ${periodo === 'JULIO' ? 'ENERO A JUNIO' : 'JULIO A DICIEMBRE'} de ${anio} la cantidad de S/. ${roundedTotal.toFixed(2)} (${numberToWordsEs(roundedTotal)} SOLES).`,
    rows
  }
}

export async function getAllGratifications(filters = {}) {
  const { anio, periodo } = normalizeGratificationArgs(filters.anio, filters.periodo)

  const rows = await query(
    `SELECT 
      g.id,
      g.trabajador_id,
      CONCAT(t.nombres, ' ', t.apellidos) AS workerName,
      g.anio,
      g.periodo,
      g.total,
      g.estado
     FROM gratificaciones g
     JOIN trabajadores t ON g.trabajador_id = t.id
     WHERE g.anio = ? AND g.periodo = ?
     ORDER BY g.id ASC`,
    [anio, periodo]
  )

  if (rows.length === 0) return []

  const results = []
  for (const r of rows) {
    const details = await query(
      'SELECT mes, tarifa_hora, pago_base_mes, horas_trabajadas, gratificacion_mes FROM detalle_gratificacion WHERE gratificacion_id = ? ORDER BY id ASC',
      [r.id]
    )
    results.push({
      id: String(r.id),
      workerId: String(r.trabajador_id),
      worker: r.workerName,
      anio: r.anio,
      periodo: r.periodo,
      total: `S/ ${Number(r.total).toFixed(2)}`,
      rawTotal: Number(r.total),
      status: r.estado,
      details: details.map(d => ({
        month: d.mes,
        rate: `S/ ${Number(d.tarifa_hora || 6.00).toFixed(2)}`,
        base: `S/ ${Number(d.pago_base_mes).toFixed(2)}`,
        hours: d.horas_trabajadas,
        total: `S/ ${Number(d.pago_base_mes).toFixed(2)}`,
        gratification: `S/ ${Number(d.gratificacion_mes).toFixed(2)}`
      }))
    })
  }

  return results
}
