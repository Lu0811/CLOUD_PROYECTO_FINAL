import { query } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { formatDmy } from '../utils/payPeriods.js'
import { toLocalString } from './zkClient.js'
import { listPeriods } from './payrollPeriodService.js'

// Resumen que se muestra al entrar a una sección, antes de elegir trabajador.
// Cada tarjeta trae la lista de personas que la componen: al hacer clic en una
// persona se abre directamente su información.

const OPEN_SHIFT_HOURS = 16 // igual que la duración máxima de turno del reloj
const money = n => `S/ ${Number(n || 0).toFixed(2)}`
const NAME_SQL = "CONCAT(t.nombres, ' ', t.apellidos)"

function card(key, label, value, { tone = 'neutral', hint = '', people = [] } = {}) {
  return { key, label, value, tone, hint, people }
}

const person = (id, nombre, detalle = '') => ({ id: String(id), nombre, detalle })

function localNow() {
  const now = toLocalString(new Date())
  return { now, today: now.slice(0, 10), year: Number(now.slice(0, 4)), month: Number(now.slice(5, 7)) }
}

function addDaysIso(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

const activeWorkers = () =>
  query(`SELECT t.id, ${NAME_SQL} AS nombre, t.tipo_pago FROM trabajadores t WHERE t.estado = 'Activo' ORDER BY t.nombres, t.apellidos`)

/* ------------------------------------------------------------------ ASISTENCIA */
async function attendanceSummary() {
  const { today } = localNow()
  const openCutoff = toLocalString(new Date(Date.now() - OPEN_SHIFT_HOURS * 3600_000))
  const workers = await activeWorkers()

  const marked = await query(
    `SELECT a.trabajador_id AS id, ${NAME_SQL} AS nombre, TIME_FORMAT(MIN(a.hora_entrada), '%H:%i') AS entrada
     FROM asistencias a JOIN trabajadores t ON t.id = a.trabajador_id
     WHERE a.fecha = ? GROUP BY a.trabajador_id, t.nombres, t.apellidos ORDER BY entrada`,
    [today]
  )
  const markedIds = new Set(marked.map(m => String(m.id)))

  const open = await query(
    `SELECT a.trabajador_id AS id, ${NAME_SQL} AS nombre, DATE_FORMAT(a.fecha, '%Y-%m-%d') AS fecha, TIME_FORMAT(a.hora_entrada, '%H:%i') AS entrada
     FROM asistencias a JOIN trabajadores t ON t.id = a.trabajador_id
     WHERE a.hora_salida IS NULL AND TIMESTAMP(a.fecha, a.hora_entrada) >= ?
     ORDER BY a.fecha, a.hora_entrada`,
    [openCutoff]
  )
  const incomplete = await query(
    `SELECT a.trabajador_id AS id, ${NAME_SQL} AS nombre, DATE_FORMAT(a.fecha, '%Y-%m-%d') AS fecha, TIME_FORMAT(a.hora_entrada, '%H:%i') AS entrada
     FROM asistencias a JOIN trabajadores t ON t.id = a.trabajador_id
     WHERE a.hora_salida IS NULL AND TIMESTAMP(a.fecha, a.hora_entrada) < ? AND a.fecha >= ?
     ORDER BY a.fecha DESC, a.hora_entrada DESC`,
    [openCutoff, addDaysIso(today, -7)]
  )
  // Un turno nocturno abierto desde ayer cuenta como "trabajando" aunque no marcó hoy.
  const workingIds = new Set(open.map(o => String(o.id)))
  const notMarked = workers.filter(w => !markedIds.has(String(w.id)) && !workingIds.has(String(w.id)))

  return [
    card('marcaron', 'Marcaron hoy', `${marked.length} de ${workers.length}`, {
      tone: 'good', hint: 'Trabajadores activos con asistencia hoy',
      people: marked.map(m => person(m.id, m.nombre, `Entrada ${m.entrada}`))
    }),
    card('trabajando', 'Trabajando ahora', open.length, {
      tone: 'info', hint: 'Turnos abiertos: marcaron entrada y aún no la salida',
      people: open.map(o => person(o.id, o.nombre, `Desde ${o.fecha === today ? '' : `${formatDmy(o.fecha)} `}${o.entrada}`))
    }),
    card('sin-salida', 'Olvidaron marcar salida', incomplete.length, {
      tone: incomplete.length ? 'warn' : 'neutral', hint: 'Últimos 7 días: turno sin salida, hay que corregirlo',
      people: incomplete.map(i => person(i.id, i.nombre, `${formatDmy(i.fecha)} entrada ${i.entrada}`))
    }),
    card('no-marcaron', 'No marcaron hoy', notMarked.length, {
      tone: 'neutral', hint: 'Activos sin marcación hoy (descanso, falta o aún no llegan)',
      people: notMarked.map(w => person(w.id, w.nombre))
    })
  ]
}

/* ------------------------------------------------------------------ PAGOS */
async function payrollSummary() {
  const { today, year, month } = localNow()
  const workers = await activeWorkers()
  const years = month === 1 ? [year - 1, year] : [year] // en enero también diciembre pasado
  const overdue = []
  const noFrequency = []

  for (const w of workers) {
    let pending = []
    try {
      for (const y of years) {
        const periods = await listPeriods(w.id, { anio: y })
        pending = pending.concat(periods.filter(p => p.estado === 'PENDIENTE' && p.fin < today))
      }
    } catch (err) {
      if (err.code === 'NO_FREQUENCY') { noFrequency.push(person(w.id, w.nombre, 'Sin frecuencia de pago configurada')); continue }
      throw err
    }
    if (pending.length) {
      const oldest = pending.reduce((a, b) => (a.inicio < b.inicio ? a : b))
      overdue.push(person(w.id, w.nombre, `${pending.length} ${pending.length === 1 ? 'período' : 'períodos'} · desde ${formatDmy(oldest.inicio)}`))
    }
  }

  const monthStart = `${String(year)}-${String(month).padStart(2, '0')}-01`
  const paid = await query(
    `SELECT p.trabajador_id AS id, ${NAME_SQL} AS nombre, p.total, DATE_FORMAT(p.fecha_pago, '%Y-%m-%d') AS fecha
     FROM pagos p JOIN trabajadores t ON t.id = p.trabajador_id
     WHERE p.estado = 'PAGADO' AND p.fecha_pago >= ? ORDER BY p.fecha_pago DESC`,
    [monthStart]
  )
  const paidTotal = paid.reduce((s, p) => s + Number(p.total), 0)

  const cards = [
    card('por-pagar', 'Con pagos pendientes', overdue.length, {
      tone: overdue.length ? 'warn' : 'good', hint: 'Períodos ya terminados que aún no se pagan',
      people: overdue
    }),
    card('pagados', 'Pagos hechos este mes', paid.length, {
      tone: 'good', hint: `Total pagado: ${money(paidTotal)}`,
      people: paid.map(p => person(p.id, p.nombre, `${money(p.total)} · ${formatDmy(p.fecha)}`))
    }),
    card('activos', 'Trabajadores activos', workers.length, {
      tone: 'neutral', hint: `${workers.filter(w => w.tipo_pago === 'SUELDO_FIJO').length} sueldo fijo · ${workers.filter(w => w.tipo_pago !== 'SUELDO_FIJO').length} por horas`,
      people: workers.map(w => person(w.id, w.nombre, w.tipo_pago === 'SUELDO_FIJO' ? 'Sueldo fijo' : 'Por horas'))
    })
  ]
  if (noFrequency.length) {
    cards.push(card('sin-frecuencia', 'Revisar configuración', noFrequency.length, { tone: 'warn', hint: 'No tienen frecuencia de pago', people: noFrequency }))
  }
  return cards
}

/* ------------------------------------------------------------------ DESCUENTOS */
async function discountsSummary() {
  const { year, month } = localNow()
  const rows = await query(
    `SELECT d.trabajador_id AS id, ${NAME_SQL} AS nombre, COUNT(*) AS cantidad, SUM(d.saldo_pendiente) AS saldo
     FROM descuentos d JOIN trabajadores t ON t.id = d.trabajador_id
     WHERE d.estado NOT IN ('ANULADO', 'PAGADO') AND d.saldo_pendiente > 0
     GROUP BY d.trabajador_id, t.nombres, t.apellidos ORDER BY saldo DESC`
  )
  const total = rows.reduce((s, r) => s + Number(r.saldo), 0)
  const monthRows = await query(
    `SELECT d.trabajador_id AS id, ${NAME_SQL} AS nombre, d.concepto, d.monto, DATE_FORMAT(d.fecha, '%Y-%m-%d') AS fecha
     FROM descuentos d JOIN trabajadores t ON t.id = d.trabajador_id
     WHERE d.estado <> 'ANULADO' AND YEAR(d.fecha) = ? AND MONTH(d.fecha) = ? ORDER BY d.fecha DESC`,
    [year, month]
  )
  return [
    card('por-cobrar', 'Con saldo por cobrar', rows.length, {
      tone: rows.length ? 'warn' : 'good', hint: `Saldo total pendiente: ${money(total)}`,
      people: rows.map(r => person(r.id, r.nombre, `${money(r.saldo)} · ${r.cantidad} ${Number(r.cantidad) === 1 ? 'descuento' : 'descuentos'}`))
    }),
    card('este-mes', 'Registrados este mes', monthRows.length, {
      tone: 'neutral', hint: `Total: ${money(monthRows.reduce((s, r) => s + Number(r.monto), 0))}`,
      people: monthRows.map(r => person(r.id, r.nombre, `${r.concepto} · ${money(r.monto)} · ${formatDmy(r.fecha)}`))
    })
  ]
}

/* ------------------------------------------------------------------ TRABAJOS EXTRAS */
async function extraWorksSummary() {
  const { year, month } = localNow()
  const unpaid = await query(
    `SELECT r.trabajador_id AS id, ${NAME_SQL} AS nombre, COUNT(*) AS cantidad, SUM(r.precio_aplicado) AS total
     FROM registro_trabajos_extras r JOIN trabajadores t ON t.id = r.trabajador_id
     WHERE r.estado IN ('Registrado', 'Pendiente', 'Aprobado')
     GROUP BY r.trabajador_id, t.nombres, t.apellidos ORDER BY total DESC`
  )
  const monthRows = await query(
    `SELECT r.trabajador_id AS id, ${NAME_SQL} AS nombre, COUNT(*) AS cantidad, SUM(r.precio_aplicado) AS total
     FROM registro_trabajos_extras r JOIN trabajadores t ON t.id = r.trabajador_id
     WHERE r.estado <> 'Anulado' AND YEAR(r.fecha) = ? AND MONTH(r.fecha) = ?
     GROUP BY r.trabajador_id, t.nombres, t.apellidos ORDER BY total DESC`,
    [year, month]
  )
  const sum = rows => rows.reduce((s, r) => s + Number(r.total), 0)
  const count = rows => rows.reduce((s, r) => s + Number(r.cantidad), 0)
  return [
    card('por-pagar', 'Por pagar', count(unpaid), {
      tone: unpaid.length ? 'warn' : 'good', hint: `${money(sum(unpaid))} de ${unpaid.length} ${unpaid.length === 1 ? 'trabajador' : 'trabajadores'}`,
      people: unpaid.map(r => person(r.id, r.nombre, `${r.cantidad} · ${money(r.total)}`))
    }),
    card('este-mes', 'Realizados este mes', count(monthRows), {
      tone: 'neutral', hint: `Total: ${money(sum(monthRows))}`,
      people: monthRows.map(r => person(r.id, r.nombre, `${r.cantidad} · ${money(r.total)}`))
    })
  ]
}

/* ------------------------------------------------------------------ GRATIFICACIÓN */
async function gratificationSummary() {
  const { year, month } = localNow()
  const periodo = month <= 6 ? 'JULIO' : 'DICIEMBRE'
  const label = `${periodo === 'JULIO' ? 'Julio' : 'Diciembre'} ${year}`
  const workers = await activeWorkers()
  const rows = await query(
    `SELECT g.trabajador_id AS id, g.estado, g.total FROM gratificaciones g WHERE g.anio = ? AND g.periodo = ?`,
    [year, periodo]
  )
  const byWorker = new Map(rows.map(r => [String(r.id), r]))
  const paid = workers.filter(w => byWorker.get(String(w.id))?.estado === 'PAGADO')
  const unpaid = workers.filter(w => byWorker.get(String(w.id))?.estado !== 'PAGADO')
  const paidTotal = paid.reduce((s, w) => s + Number(byWorker.get(String(w.id)).total), 0)
  return [
    card('pagadas', `Pagadas · ${label}`, `${paid.length} de ${workers.length}`, {
      tone: paid.length === workers.length ? 'good' : 'info', hint: `Total pagado: ${money(paidTotal)}`,
      people: paid.map(w => person(w.id, w.nombre, money(byWorker.get(String(w.id)).total)))
    }),
    card('falta-pagar', 'Falta pagar', unpaid.length, {
      tone: unpaid.length ? 'warn' : 'good', hint: 'Trabajadores activos sin gratificación pagada',
      people: unpaid.map(w => {
        const g = byWorker.get(String(w.id))
        return person(w.id, w.nombre, g ? `Calculada · ${money(g.total)}` : 'Sin calcular')
      })
    }),
    card('periodo', 'Período', label, {
      tone: 'neutral', hint: periodo === 'JULIO' ? 'Semestre enero–junio · se paga hasta el 15 de julio' : 'Semestre julio–diciembre · se paga hasta el 15 de diciembre'
    })
  ]
}

/* ------------------------------------------------------------------ RELOJ */
async function clockStatus() {
  if (!(process.env.ZK_IP || '').trim()) return null
  const [last] = await query(
    `SELECT estado, DATE_FORMAT(finalizada_at, '%Y-%m-%d %H:%i:%s') AS finalizada, mensaje
     FROM biometrico_sincronizaciones ORDER BY id DESC LIMIT 1`
  )
  if (!last) return { estado: 'SIN_SINCRONIZAR' }
  const minutes = Math.max(0, Math.round((Date.now() - new Date(last.finalizada.replace(' ', 'T')).getTime()) / 60000))
  return { estado: last.estado, haceMinutos: minutes, mensaje: last.mensaje || null }
}

const BUILDERS = {
  asistencia: attendanceSummary,
  pagos: payrollSummary,
  'resumen-pago': payrollSummary,
  descuentos: discountsSummary,
  'trabajos-extras': extraWorksSummary,
  gratificaciones: gratificationSummary
}

export async function getSectionSummary(section) {
  const build = BUILDERS[section]
  if (!build) throw httpError(404, 'Sección sin resumen', 'NOT_FOUND')
  const [tarjetas, reloj] = await Promise.all([build(), clockStatus()])
  return { seccion: section, fecha: localNow().today, tarjetas, reloj }
}
