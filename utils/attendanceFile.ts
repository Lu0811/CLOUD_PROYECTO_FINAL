// Lectura de archivos de asistencia: CSV (con coma, punto y coma o tabulación) y
// Excel .xlsx, sin librerías externas. Además normaliza las fechas y horas en los
// formatos que suele producir Excel en una PC en español.

/* ------------------------------------------------------------------ CSV */

/** Separa un CSV en filas y columnas respetando comillas ("a;b" es una sola celda). */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '')
  const firstLine = clean.split(/\r?\n/, 1)[0] || ''
  const counts = { ';': firstLine.split(';').length, ',': firstLine.split(',').length, '\t': firstLine.split('\t').length }
  const sep = (Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]) as ';' | ',' | '\t'

  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.map(r => r.map(c => c.trim()))
}

/* ------------------------------------------------------------------ XLSX */

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Lee los archivos de un .zip (un .xlsx es un zip con XML adentro). */
async function unzip(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  let eocd = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('El archivo no es un Excel válido (.xlsx).')
  const count = view.getUint16(eocd + 10, true)
  let p = view.getUint32(eocd + 16, true)
  const files = new Map<string, Uint8Array>()
  const decoder = new TextDecoder()
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) break
    const method = view.getUint16(p + 10, true)
    const compSize = view.getUint32(p + 20, true)
    const nameLen = view.getUint16(p + 28, true)
    const extraLen = view.getUint16(p + 30, true)
    const commentLen = view.getUint16(p + 32, true)
    const localOffset = view.getUint32(p + 42, true)
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (!name.endsWith('.xml') && !name.endsWith('.rels')) continue
    const start = localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true)
    const raw = bytes.subarray(start, start + compSize)
    files.set(name, method === 0 ? raw : await inflate(raw))
  }
  return files
}

const xml = (data?: Uint8Array) => data ? new DOMParser().parseFromString(new TextDecoder().decode(data), 'application/xml') : null
const colIndex = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((acc, ch) => acc * 26 + ch.charCodeAt(0) - 64, 0) - 1

/** Primera hoja de un .xlsx como filas y columnas de texto. Las fechas y horas quedan como número de Excel. */
export async function readXlsx(buffer: ArrayBuffer): Promise<string[][]> {
  const files = await unzip(buffer)
  const shared = Array.from(xml(files.get('xl/sharedStrings.xml'))?.getElementsByTagName('si') || [])
    .map(si => Array.from(si.getElementsByTagName('t')).map(t => t.textContent || '').join(''))

  // Primera hoja según el libro (si no, sheet1.xml).
  let sheetPath = 'xl/worksheets/sheet1.xml'
  const firstSheet = xml(files.get('xl/workbook.xml'))?.getElementsByTagName('sheet')[0]
  const relId = firstSheet?.getAttribute('r:id') || firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
  if (relId) {
    const rel = Array.from(xml(files.get('xl/_rels/workbook.xml.rels'))?.getElementsByTagName('Relationship') || []).find(r => r.getAttribute('Id') === relId)
    const target = rel?.getAttribute('Target')
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
  }
  const sheet = xml(files.get(sheetPath))
  if (!sheet) throw new Error('No se encontró ninguna hoja en el Excel.')

  const rows: string[][] = []
  for (const r of Array.from(sheet.getElementsByTagName('row'))) {
    const rowNum = Number(r.getAttribute('r')) - 1
    const out: string[] = []
    for (const c of Array.from(r.getElementsByTagName('c'))) {
      const type = c.getAttribute('t')
      const v = c.getElementsByTagName('v')[0]?.textContent ?? ''
      const value = type === 's' ? (shared[Number(v)] ?? '')
        : type === 'inlineStr' ? Array.from(c.getElementsByTagName('t')).map(t => t.textContent || '').join('')
          : v
      out[colIndex(c.getAttribute('r') || 'A1')] = value.trim()
    }
    rows[rowNum] = Array.from(out, x => x ?? '')
  }
  return Array.from(rows, r => r ?? [])
}

/** Lee un archivo .csv/.txt/.xlsx y devuelve sus filas. */
export async function readSpreadsheet(file: File): Promise<string[][]> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.xlsx')) return readXlsx(await file.arrayBuffer())
  if (name.endsWith('.xls')) throw new Error('El formato .xls (Excel antiguo) no se puede leer. En Excel usa "Guardar como" → "Libro de Excel (.xlsx)" o "CSV".')
  if (name.endsWith('.csv') || name.endsWith('.txt')) return parseCsv(await file.text())
  throw new Error('Formato no admitido. Sube un archivo Excel (.xlsx) o CSV.')
}

/* ------------------------------------------------------------------ FECHAS Y HORAS */

const pad = (n: number) => String(n).padStart(2, '0')

function validIso(y: number, m: number, d: number) {
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null
}

/**
 * Fecha a AAAA-MM-DD. Acepta 2026-01-05, 2026/01/05, 05/01/2026, 5-1-26 (día primero,
 * como en Perú) y el número de fecha de Excel. Devuelve null si no es una fecha real.
 */
export function normalizeDate(value: string): string | null {
  const v = (value || '').trim().split(/[ T]/)[0]
  if (!v) return null
  if (/^\d+(\.\d+)?$/.test(v)) {
    const serial = Math.floor(Number(v))
    if (serial < 20000 || serial > 80000) return null // fuera de 1954–2119: no es una fecha
    const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86400000)
    return dt.toISOString().slice(0, 10)
  }
  let m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/)
  if (m) return validIso(Number(m[1]), Number(m[2]), Number(m[3]))
  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/)
  if (m) return validIso(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]))
  return null
}

/**
 * Hora a HH:MM. Acepta 8:30, 08:30:00, 8:30 a. m., 8:30 PM y la fracción de día de Excel (0.3541…).
 * Devuelve '' si está vacía y null si no es una hora válida.
 */
export function normalizeTime(value: string): string | null {
  const raw = (value || '').trim()
  if (!raw) return ''
  if (/^\d*\.\d+$|^0$/.test(raw)) {
    const total = Math.round((Number(raw) % 1) * 1440) % 1440
    return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`
  }
  const v = raw.toLowerCase().replace(/\s+/g, ' ')
  const m = v.match(/^(\d{1,2})[:.h](\d{2})(?::(\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?$/)
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2])
  const suffix = m[4]?.replace(/[.\s]/g, '')
  if (suffix) {
    if (h < 1 || h > 12) return null
    if (suffix === 'pm' && h !== 12) h += 12
    if (suffix === 'am' && h === 12) h = 0
  }
  if (h > 23 || min > 59) return null
  return `${pad(h)}:${pad(min)}`
}

/** DNI de 8 dígitos. Excel suele borrar el 0 inicial (07123456 → 7123456): se recupera. */
export function normalizeDni(value: string): string {
  const digits = (value || '').replace(/\D/g, '')
  return digits.length === 7 ? `0${digits}` : digits
}
