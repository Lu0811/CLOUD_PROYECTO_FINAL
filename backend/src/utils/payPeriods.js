/**
 * Utilidades puras de fechas y períodos de pago.
 *
 * Todas las fechas se manejan como texto ISO "YYYY-MM-DD" y la aritmética se hace
 * en UTC, para que la zona horaria del servidor no desplace ningún día.
 *
 * Reglas de negocio:
 *  - Semana de pago: lunes a domingo.
 *  - Mes de pago: del día 1 al último día del mes.
 *  - Un período nunca sale de la vigencia de su frecuencia ni del vínculo laboral
 *    (ingreso/cese): en esos bordes se recorta y queda como período "parcial".
 *    Así, al cambiar de frecuencia no hay días sin considerar ni días repetidos.
 *  - Una semana que cruza dos meses se paga completa y pertenece al mes en que termina.
 */

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/

export const WEEKDAYS = ['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB', 'DOM']
export const WEEKDAY_LABELS = {
  LUN: 'Lunes', MAR: 'Martes', MIE: 'Miércoles', JUE: 'Jueves', VIE: 'Viernes', SAB: 'Sábado', DOM: 'Domingo'
}
export const FREQUENCIES = ['SEMANAL', 'MENSUAL']

const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre']

export function isIsoDate(value) {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

/**
 * Fecha de hoy en la hora local del servidor (Perú), "YYYY-MM-DD".
 * No usar new Date().toISOString(): está en UTC y desde las 7 p. m. ya da el día siguiente.
 */
export function todayLocalIso(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** Normaliza un DATE de MySQL (texto o Date) a "YYYY-MM-DD". */
export function toIso(value) {
  if (value == null) return null
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).slice(0, 10)
}

function toUtc(iso) {
  return new Date(`${iso}T00:00:00Z`)
}

export function addDays(iso, days) {
  const d = toUtc(iso)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function maxIso(a, b) { return a > b ? a : b }
export function minIso(a, b) { return a < b ? a : b }

/** Código de día de la semana (LUN..DOM) de una fecha ISO. */
export function weekdayCode(iso) {
  const jsDay = toUtc(iso).getUTCDay() // 0 = domingo
  return WEEKDAYS[(jsDay + 6) % 7]
}

export function startOfWeek(iso) {
  const offset = WEEKDAYS.indexOf(weekdayCode(iso))
  return addDays(iso, -offset)
}

export function startOfMonth(iso) {
  return `${iso.slice(0, 7)}-01`
}

export function endOfMonth(iso) {
  const d = toUtc(startOfMonth(iso))
  d.setUTCMonth(d.getUTCMonth() + 1)
  d.setUTCDate(0)
  return d.toISOString().slice(0, 10)
}

function naturalBounds(frecuencia, iso) {
  if (frecuencia === 'SEMANAL') {
    const inicio = startOfWeek(iso)
    return { inicio, fin: addDays(inicio, 6) }
  }
  return { inicio: startOfMonth(iso), fin: endOfMonth(iso) }
}

export function formatDmy(iso) {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

/** Número de semana ISO-8601 (la semana 1 contiene el primer jueves del año). */
export function isoWeekNumber(iso) {
  const thursday = addDays(startOfWeek(iso), 3)
  const firstThursdayYearStart = `${thursday.slice(0, 4)}-01-01`
  const diff = (toUtc(thursday) - toUtc(firstThursdayYearStart)) / 86400000
  return Math.floor(diff / 7) + 1
}

export function periodLabel(period) {
  const rango = `${formatDmy(period.inicio)} – ${formatDmy(period.fin)}`
  if (period.frecuencia === 'SEMANAL') {
    return `Semana ${isoWeekNumber(period.natural_inicio)} · ${rango}${period.parcial ? ' (parcial)' : ''}`
  }
  const mes = MONTH_NAMES[Number(period.fin.slice(5, 7)) - 1]
  return `${mes} ${period.fin.slice(0, 4)} · ${rango}${period.parcial ? ' (parcial)' : ''}`
}

/**
 * Genera los períodos de pago que se cruzan con [desde, hasta].
 *
 * @param segments  vigencias de frecuencia [{ frecuencia, fecha_inicio, fecha_fin|null }]
 * @param employment { ingreso, salida|null } del trabajador
 */
export function buildPeriods(segments, employment, desde, hasta) {
  const periods = []
  for (const seg of segments) {
    const segStart = maxIso(toIso(seg.fecha_inicio), employment.ingreso)
    let segEnd = seg.fecha_fin ? toIso(seg.fecha_fin) : '9999-12-31'
    if (employment.salida) segEnd = minIso(segEnd, employment.salida)
    const from = maxIso(segStart, desde)
    const to = minIso(segEnd, hasta)
    if (from > to) continue

    let cursor = naturalBounds(seg.frecuencia, from).inicio
    while (cursor <= to) {
      const natural = naturalBounds(seg.frecuencia, cursor)
      const inicio = maxIso(natural.inicio, segStart)
      const fin = minIso(natural.fin, segEnd)
      if (inicio <= fin && fin >= desde && inicio <= hasta) {
        const period = {
          frecuencia: seg.frecuencia,
          inicio,
          fin,
          natural_inicio: natural.inicio,
          natural_fin: natural.fin,
          parcial: inicio !== natural.inicio || fin !== natural.fin,
          // Una semana que cruza meses cuenta en el mes en que termina.
          mes: Number(fin.slice(5, 7)),
          anio: Number(fin.slice(0, 4))
        }
        period.etiqueta = periodLabel(period)
        periods.push(period)
      }
      cursor = addDays(natural.fin, 1)
    }
  }
  return periods.sort((a, b) => (a.inicio < b.inicio ? -1 : 1))
}

// ── Días de aplicación de una tarifa ─────────────────────────────────────

function normalizeText(text) {
  return String(text || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().trim()
}

const NAME_TO_CODE = {
  lunes: 'LUN', lun: 'LUN', martes: 'MAR', mar: 'MAR', miercoles: 'MIE', mie: 'MIE',
  jueves: 'JUE', jue: 'JUE', viernes: 'VIE', vie: 'VIE', sabado: 'SAB', sab: 'SAB', domingo: 'DOM', dom: 'DOM'
}

/**
 * Convierte el campo tarifas.dias_aplicables a una lista de códigos.
 * Acepta el formato nuevo ("LUN,MAR,MIE") y los textos antiguos
 * ("Lunes - Viernes", "Lunes a Sábado", "Sábado", "Todos", "Lunes - Domingo").
 * Devuelve [] si el texto no se puede interpretar.
 */
export function parseDias(value) {
  const text = normalizeText(value)
  if (!text) return []
  if (text === 'todos' || text === 'todos los dias') return [...WEEKDAYS]

  const range = text.match(/^([a-z]+)\s*(?:-|a|al|hasta)\s*([a-z]+)$/)
  if (range && NAME_TO_CODE[range[1]] && NAME_TO_CODE[range[2]]) {
    const from = WEEKDAYS.indexOf(NAME_TO_CODE[range[1]])
    const to = WEEKDAYS.indexOf(NAME_TO_CODE[range[2]])
    if (from <= to) return WEEKDAYS.slice(from, to + 1)
    return []
  }

  const parts = text.split(/\s*(?:,|;|\by\b)\s*/).filter(Boolean)
  const codes = parts.map(part => NAME_TO_CODE[part])
  if (codes.some(code => !code)) return []
  return WEEKDAYS.filter(code => codes.includes(code))
}

export function serializeDias(codes) {
  return WEEKDAYS.filter(code => codes.includes(code)).join(',')
}

export function describeDias(codes) {
  const ordered = WEEKDAYS.filter(code => codes.includes(code))
  if (ordered.length === 7) return 'Todos los días'
  const indexes = ordered.map(code => WEEKDAYS.indexOf(code))
  const contiguous = indexes.every((value, i) => i === 0 || value === indexes[i - 1] + 1)
  if (contiguous && ordered.length > 2) {
    return `${WEEKDAY_LABELS[ordered[0]]} a ${WEEKDAY_LABELS[ordered[ordered.length - 1]]}`
  }
  return ordered.map(code => WEEKDAY_LABELS[code]).join(', ')
}

export function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100
}
