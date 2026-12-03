'use client'

import React, { useState, useRef } from 'react'
import {
  X,
  Download,
  Upload,
  CheckCircle2,
  FileText,
  Loader2,
  HelpCircle
} from 'lucide-react'
import { attendanceService, type BulkImportResult } from '@/services/attendanceService'
import { Employee } from '@/services/employeeService'
import { useToast } from '@/hooks/useToast'
import { normalizeDate, normalizeDni, normalizeTime, readSpreadsheet } from '@/utils/attendanceFile'
import { downloadCsv } from '@/utils/csv'

interface ImportAttendanceModalProps {
  isOpen: boolean
  onClose: () => void
  employees?: Employee[]
  onSuccess?: () => void
}

interface ParsedRecord {
  /** Número de fila en el archivo (para el listado de pendientes). */
  fila: number
  dni: string
  nombre?: string
  workerName?: string
  fecha: string
  hora_entrada: string
  hora_salida?: string
  observacion?: string
  isValid: boolean
  validationError?: string
  /** La salida es al día siguiente (turno que pasa la medianoche). */
  nextDay?: boolean
}

const MAX_SHIFT_MINUTES = 16 * 60

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
const dmy = (iso: string) => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : ''
function todayLocal() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Encuentra la columna por su título (sin importar mayúsculas, tildes ni espacios). */
function findColumn(headers: string[], ...names: string[]) {
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z]/g, '')
  const h = headers.map(norm)
  for (const n of names) {
    const i = h.indexOf(norm(n))
    if (i !== -1) return i
  }
  // Títulos parecidos, por ejemplo "Hora de entrada".
  for (const n of names) {
    const i = h.findIndex(x => x.includes(norm(n)))
    if (i !== -1) return i
  }
  return -1
}

/**
 * Plantilla de asistencias: una fila por cada trabajador activo, lista para llenar.
 * El DNI va como texto (="0712...") para que Excel no le borre el 0 inicial.
 */
export function downloadAttendanceTemplate(employees: Array<{ dni: string; name: string; status?: string }>) {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`
  const active = employees.filter(e => e.status !== 'Inactivo' && e.dni)
  const lines = [
    'DNI;NOMBRE;FECHA;HORA_ENTRADA;HORA_SALIDA;OBSERVACION',
    ...active.map(e => `="${e.dni}";${esc(e.name)};;;;`)
  ]
  // Punto y coma + BOM: Excel en español lo abre directo en columnas y con tildes.
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'plantilla_asistencias.csv'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

// Columnas de la plantilla (mismo orden que el CSV que se descarga).
const TEMPLATE_COLUMNS = [
  { name: 'DNI', example: '70000001', hint: '8 dígitos, trabajador registrado', required: true },
  { name: 'NOMBRE', example: 'Juan Pérez', hint: 'Solo como referencia', required: false },
  { name: 'FECHA', example: '05/01/2026', hint: 'DD/MM/AAAA (o como la ponga Excel)', required: true },
  { name: 'HORA_ENTRADA', example: '08:30', hint: 'HH:MM (24 h o a. m./p. m.)', required: true },
  { name: 'HORA_SALIDA', example: '17:00', hint: 'Si es menor que la entrada, es del día siguiente', required: false },
  { name: 'OBSERVACION', example: 'Jornada normal', hint: 'Texto libre', required: false }
]

function StepBadge({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 28,
        height: 28,
        borderRadius: '50%',
        background: 'var(--navy)',
        color: '#fff',
        display: 'grid',
        placeItems: 'center',
        fontSize: 13,
        fontWeight: 800,
        flexShrink: 0
      }}
    >
      {n}
    </span>
  )
}

export function ImportAttendanceModal({
  isOpen,
  onClose,
  employees = [],
  onSuccess
}: ImportAttendanceModalProps) {
  const toast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [fileName, setFileName] = useState<string | null>(null)
  const [parsedRows, setParsedRows] = useState<ParsedRecord[]>([])
  const [importing, setImporting] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [importResult, setImportResult] = useState<BulkImportResult | null>(null)

  if (!isOpen) return null

  const handleDownloadTemplate = () => {
    downloadAttendanceTemplate(employees)
    toast.success('Plantilla descargada con la lista de trabajadores activos.')
  }

  // Leer el archivo (Excel .xlsx o CSV) y validar cada fila antes de enviarla.
  const handleFileProcess = async (file: File) => {
    setImportResult(null)
    try {
      const rows = await readSpreadsheet(file)
      setFileName(file.name)
      processRows(rows)
    } catch (err: any) {
      toast.error(err.message || 'No se pudo leer el archivo.')
    }
  }

  const processRows = (table: string[][]) => {
    const headerRow = table.findIndex(r => findColumn(r, 'DNI') !== -1)
    if (headerRow === -1) {
      toast.error('No se encontró la fila de títulos: el archivo debe tener las columnas DNI, FECHA y HORA_ENTRADA.')
      return
    }
    const headers = table[headerRow]
    const dniIdx = findColumn(headers, 'DNI')
    const fechaIdx = findColumn(headers, 'FECHA', 'DIA', 'DATE')
    const inIdx = findColumn(headers, 'HORA_ENTRADA', 'ENTRADA', 'HORA ENTRADA', 'INGRESO')
    const outIdx = findColumn(headers, 'HORA_SALIDA', 'SALIDA', 'HORA SALIDA')
    const obsIdx = findColumn(headers, 'OBSERVACION', 'OBSERVACIONES', 'NOTA', 'MOTIVO')
    const nameIdx = findColumn(headers, 'NOMBRE', 'NOMBRES', 'TRABAJADOR')
    if (fechaIdx === -1 || inIdx === -1) {
      toast.error('El archivo debe tener las columnas DNI, FECHA y HORA_ENTRADA como mínimo.')
      return
    }

    const workers = new Map(employees.map(e => [String(e.dni).trim(), e]))
    const today = todayLocal()
    const seen = new Map<string, number>()
    const rows: ParsedRecord[] = []

    for (let i = headerRow + 1; i < table.length; i++) {
      const cols = table[i] || []
      const get = (idx: number) => (idx === -1 ? '' : String(cols[idx] ?? '').trim())
      const rawFecha = get(fechaIdx)
      const rawIn = get(inIdx)
      const rawOut = get(outIdx)
      // Filas vacías o de la plantilla sin llenar (solo DNI y nombre): se ignoran.
      if (!rawFecha && !rawIn && !rawOut) continue

      const dni = normalizeDni(get(dniIdx))
      const worker = workers.get(dni)
      const fecha = normalizeDate(rawFecha)
      const entrada = normalizeTime(rawIn)
      const salida = normalizeTime(rawOut)

      let error = ''
      if (dni.length !== 8) error = 'DNI inválido (debe tener 8 dígitos)'
      else if (!worker) error = `DNI ${dni} no está registrado en Trabajadores`
      else if (worker.status === 'Inactivo') error = 'El trabajador está dado de baja'
      else if (!fecha) error = `Fecha no válida: "${rawFecha || 'vacía'}" (usa DD/MM/AAAA)`
      else if (fecha > today) error = 'La fecha es futura'
      else if (!entrada) error = rawIn ? `Hora de entrada no válida: "${rawIn}"` : 'Falta la hora de entrada'
      else if (salida === null) error = `Hora de salida no válida: "${rawOut}"`
      else if (salida && salida === entrada) error = 'La entrada y la salida son iguales'

      let nextDay = false
      if (!error && entrada && salida) {
        let minutes = toMin(salida) - toMin(entrada)
        if (minutes < 0) { minutes += 1440; nextDay = true }
        if (minutes > MAX_SHIFT_MINUTES) error = `Turno de ${Math.floor(minutes / 60)} h: revisa las horas (máximo 16 h)`
      }
      if (!error) {
        const key = `${dni}|${fecha}|${entrada}`
        if (seen.has(key)) error = `Repetida: es igual a la fila ${seen.get(key)}`
        else seen.set(key, i + 1)
      }

      rows.push({
        fila: i + 1,
        dni,
        nombre: get(nameIdx),
        workerName: worker?.name || get(nameIdx) || 'No identificado',
        fecha: fecha || rawFecha,
        hora_entrada: entrada ? `${entrada}:00` : rawIn,
        hora_salida: salida ? `${salida}:00` : undefined,
        observacion: get(obsIdx),
        isValid: !error,
        validationError: error,
        nextDay
      })
    }

    if (rows.length === 0) {
      toast.error('El archivo no tiene marcaciones: llena al menos una fila con FECHA y HORA_ENTRADA.')
      setParsedRows([])
      return
    }
    setParsedRows(rows)
    const validCount = rows.filter(r => r.isValid).length
    toast.success(`Archivo leído: ${validCount} de ${rows.length} marcaciones listas para importar.`)
  }

  // Guardar en la base de datos
  const handleConfirmImport = async () => {
    const validRecords = parsedRows.filter(r => r.isValid)
    if (validRecords.length === 0) {
      toast.error('No hay registros válidos para importar.')
      return
    }

    setImporting(true)
    try {
      const res = await attendanceService.bulkImport(
        validRecords.map(r => ({
          fila: r.fila,
          dni: r.dni,
          fecha: r.fecha,
          hora_entrada: r.hora_entrada,
          hora_salida: r.hora_salida,
          observacion: r.observacion
        }))
      )

      onSuccess?.()
      // Las filas inválidas del archivo tampoco se subieron: se suman al listado de pendientes.
      const notSent = parsedRows.filter(r => !r.isValid).map(r => ({
        fila: r.fila, dni: r.dni, fecha: r.fecha, hora_entrada: r.hora_entrada, hora_salida: r.hora_salida ?? null,
        error: r.validationError || 'Fila inválida'
      }))
      const pending = [...notSent, ...res.errors].sort((a, b) => a.fila - b.fila)
      if (pending.length === 0) {
        toast.success(`Se importaron ${res.imported} asistencias correctamente.`)
        handleClose()
        return
      }
      toast.warning(`Se importaron ${res.imported} asistencias. ${pending.length} filas quedaron pendientes: revisa el listado.`)
      setImportResult({ ...res, failed: pending.length, errors: pending })
      setParsedRows([])
    } catch (err: any) {
      toast.error(err.message || 'Error al importar marcaciones en el servidor')
    } finally {
      setImporting(false)
    }
  }

  // Descarga las filas pendientes para corregirlas y volver a subirlas.
  const downloadPending = () => {
    if (!importResult) return
    const dmyText = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? dmy(v) : v || '')
    downloadCsv('asistencias_pendientes', [
      ['FILA', 'DNI', 'FECHA', 'HORA_ENTRADA', 'HORA_SALIDA', 'MOTIVO'],
      ...importResult.errors.map(e => [e.fila, e.dni, dmyText(e.fecha), (e.hora_entrada || '').slice(0, 5), (e.hora_salida || '').slice(0, 5), e.error])
    ])
  }

  const handleClose = () => {
    setImportResult(null)
    setFileName(null)
    setParsedRows([])
    setImporting(false)
    onClose()
  }

  const validCount = parsedRows.filter(r => r.isValid).length
  const invalidCount = parsedRows.length - validCount

  return (
    <div className="modal-overlay" style={{ zIndex: 1050 }}>
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-attendance-title"
        style={{
          maxWidth: 780,
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 16,
          border: 'none'
        }}
      >
        {/* Cabecera del Modal */}
        <div style={{
          background: 'var(--navy)',
          color: '#ffffff',
          padding: '16px 22px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              width: 34,
              height: 34,
              borderRadius: 8,
              background: 'var(--sky)',
              color: 'var(--navy)',
              display: 'grid',
              placeItems: 'center'
            }}>
              <Upload style={{ width: 18, height: 18 }} />
            </div>
            <div>
              <h3 id="import-attendance-title" style={{ margin: 0, fontSize: 16, fontWeight: 900, color: '#fff' }}>
                Importar Asistencias de Personal
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: 11.5, color: '#93c5fd' }}>
                Un solo archivo con las marcaciones de varios trabajadores (Excel o CSV)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar"
            style={{
              background: 'rgba(255,255,255,0.08)',
              border: 'none',
              borderRadius: 8,
              color: '#ffffff',
              cursor: 'pointer',
              padding: 6,
              display: 'grid',
              placeItems: 'center'
            }}
          >
            <X style={{ width: 20, height: 20 }} />
          </button>
        </div>

        {/* Contenido del Modal */}
        <div style={{ padding: '20px 24px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 18, background: '#ffffff' }}>
          {/* PASO 1: DESCARGAR PLANTILLA */}
          <section style={{
            background: '#f0f9ff',
            border: '1.5px solid #bae6fd',
            borderRadius: 12,
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 14
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, flex: '1 1 340px' }}>
              <StepBadge n={1} />
              <div>
                <strong style={{ fontSize: 13.5, color: '#0369a1', display: 'block' }}>
                  Descarga la plantilla
                </strong>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: '#334155', lineHeight: 1.5 }}>
                  Trae a todos los trabajadores activos. Llena fecha y horas (copia la fila si alguien tiene varios días o dos turnos) y guárdala como <strong>Excel</strong> o <strong>CSV</strong>.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="primary-btn"
              style={{
                background: '#0284c7',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '9px 16px',
                fontSize: 12.5,
                fontWeight: 800,
                borderRadius: 8,
                whiteSpace: 'nowrap',
                marginLeft: 'auto'
              }}
            >
              <Download style={{ width: 15, height: 15 }} />
              Descargar plantilla
            </button>
          </section>

          {/* GUÍA: CÓMO DEBE VERSE EL ARCHIVO */}
          <section>
            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--navy)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
              <HelpCircle style={{ width: 14, height: 14, color: '#0284c7' }} />
              Así debe verse tu archivo
            </div>
            <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 10 }}>
              <table style={{ width: '100%', minWidth: 0, borderCollapse: 'collapse', fontSize: 11.5 }}>
                <thead>
                  <tr>
                    {TEMPLATE_COLUMNS.map(col => (
                      <th
                        key={col.name}
                        style={{ padding: '8px 10px', background: '#f1f5f9', color: 'var(--navy)', fontSize: 10.5, letterSpacing: 0.3, textAlign: 'left', whiteSpace: 'nowrap' }}
                      >
                        {col.name}
                        {!col.required && <span style={{ fontWeight: 500, color: '#94a3b8', textTransform: 'none' }}> (opcional)</span>}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    {TEMPLATE_COLUMNS.map(col => (
                      <td key={col.name} style={{ padding: '8px 10px', fontFamily: 'ui-monospace, monospace', color: '#0f172a', borderBottom: '1px solid #f1f5f9' }}>
                        {col.example}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    {TEMPLATE_COLUMNS.map(col => (
                      <td key={col.name} style={{ padding: '6px 10px', color: '#64748b', fontSize: 10.5, whiteSpace: 'normal', verticalAlign: 'top', borderBottom: 'none' }}>
                        {col.hint}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* PASO 2: SUBIR EL ARCHIVO */}
          <section>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <StepBadge n={2} />
              <strong style={{ fontSize: 13.5, color: 'var(--navy)' }}>Sube el archivo completado</strong>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv,.txt"
              style={{ display: 'none' }}
              onChange={e => {
                const file = e.target.files?.[0]
                if (file) handleFileProcess(file)
                // Permite volver a elegir el mismo archivo después de corregirlo.
                e.target.value = ''
              }}
            />

            <div
              role="button"
              tabIndex={0}
              onKeyDown={e => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  fileInputRef.current?.click()
                }
              }}
              onDragOver={e => {
                e.preventDefault()
                setDragActive(true)
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={e => {
                e.preventDefault()
                setDragActive(false)
                const file = e.dataTransfer.files?.[0]
                if (file) handleFileProcess(file)
              }}
              onClick={() => fileInputRef.current?.click()}
              style={{
                border: `2px dashed ${dragActive ? '#0284c7' : fileName ? '#86efac' : '#cbd5e1'}`,
                background: dragActive ? '#f0f9ff' : fileName ? '#f0fdf4' : '#f8fafc',
                borderRadius: 12,
                padding: fileName ? '16px 20px' : '26px 20px',
                textAlign: fileName ? 'left' : 'center',
                cursor: 'pointer',
                transition: 'all 0.15s ease'
              }}
            >
              {fileName ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 38, height: 38, borderRadius: 9, background: '#dcfce7', color: '#16a34a', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
                    <FileText style={{ width: 20, height: 20 }} />
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--navy)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {fileName}
                    </div>
                    <small style={{ color: '#64748b' }}>{parsedRows.length} filas leídas</small>
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#0284c7', whiteSpace: 'nowrap' }}>Cambiar archivo</span>
                </div>
              ) : (
                <>
                  <Upload style={{ width: 30, height: 30, color: dragActive ? '#0284c7' : '#64748b', margin: '0 auto 8px', display: 'block' }} />
                  <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--navy)' }}>
                    Haz clic aquí o arrastra tu archivo
                  </div>
                  <small style={{ color: '#94a3b8', display: 'block', marginTop: 4 }}>
                    Excel (.xlsx) o CSV · las filas sin fecha ni horas se ignoran
                  </small>
                </>
              )}
            </div>
          </section>

          {/* RESULTADO: FILAS QUE NO SE PUDIERON SUBIR */}
          {importResult && (
            <section role="alert" style={{ border: '1.5px solid #fecaca', background: '#fff7f7', borderRadius: 12, padding: '14px 16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                <div>
                  <strong style={{ fontSize: 13.5, color: '#991b1b', display: 'block' }}>
                    {importResult.errors.length} {importResult.errors.length === 1 ? 'fila quedó pendiente' : 'filas quedaron pendientes'}
                  </strong>
                  <span style={{ fontSize: 12, color: '#475569' }}>
                    Se importaron {importResult.imported}. Las pendientes no se guardaron: corrígelas y vuelve a subirlas.
                  </span>
                </div>
                <button type="button" className="outline-btn" onClick={downloadPending} style={{ whiteSpace: 'nowrap' }}>
                  <Download style={{ width: 15, height: 15 }} /> Descargar pendientes
                </button>
              </div>
              <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid #fecaca', borderRadius: 8, background: '#fff' }}>
                <table style={{ width: '100%', minWidth: 0, borderCollapse: 'collapse', fontSize: 11.5 }}>
                  <thead>
                    <tr style={{ position: 'sticky', top: 0 }}>
                      <th style={{ padding: '7px 10px' }}>Fila</th>
                      <th style={{ padding: '7px 10px' }}>DNI</th>
                      <th style={{ padding: '7px 10px' }}>Turno</th>
                      <th style={{ padding: '7px 10px' }}>Motivo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {importResult.errors.map((e, i) => (
                      <tr key={`${e.fila}-${i}`}>
                        <td style={{ padding: '6px 10px' }}>{e.fila}</td>
                        <td style={{ padding: '6px 10px', fontFamily: 'monospace' }}>{e.dni}</td>
                        <td style={{ padding: '6px 10px' }}>
                          {e.fecha || '—'} {(e.hora_entrada || '').slice(0, 5)}{e.hora_salida ? `–${e.hora_salida.slice(0, 5)}` : ''}
                        </td>
                        <td style={{ padding: '6px 10px', color: '#b91c1c', whiteSpace: 'normal' }}>{e.error}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* VISTA PREVIA DE LAS FILAS LEÍDAS */}
          {parsedRows.length > 0 && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <StepBadge n={3} />
                  <strong style={{ fontSize: 13.5, color: 'var(--navy)' }}>
                    Revisa y confirma ({parsedRows.length} marcaciones leídas)
                  </strong>
                </div>
                <div style={{ display: 'flex', gap: 8, fontSize: 11.5, fontWeight: 700 }}>
                  <span style={{ color: '#16a34a' }}>✓ {validCount} Válidas</span>
                  {invalidCount > 0 && <span style={{ color: '#dc2626' }}>⚠ {invalidCount} con Error</span>}
                </div>
              </div>

              <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                <table style={{ width: '100%', minWidth: 0, borderCollapse: 'collapse', fontSize: 11.5 }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9', position: 'sticky', top: 0, borderBottom: '1px solid #cbd5e1' }}>
                      <th style={{ padding: '8px 10px', textAlign: 'left' }}>Fila</th>
                      <th style={{ padding: '8px 10px', textAlign: 'left' }}>DNI</th>
                      <th style={{ padding: '8px 10px', textAlign: 'left' }}>Trabajador</th>
                      <th style={{ padding: '8px 10px', textAlign: 'center' }}>Fecha</th>
                      <th style={{ padding: '8px 10px', textAlign: 'center' }}>Entrada</th>
                      <th style={{ padding: '8px 10px', textAlign: 'center' }}>Salida</th>
                      <th style={{ padding: '8px 10px', textAlign: 'left' }}>Estado / Alerta</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...parsedRows].sort((a, b) => Number(a.isValid) - Number(b.isValid) || a.fila - b.fila).map((r, i) => (
                      <tr
                        key={r.fila}
                        style={{
                          background: r.isValid ? (i % 2 === 0 ? '#fff' : '#f8fafc') : '#fef2f2',
                          borderBottom: '1px solid #f1f5f9'
                        }}
                      >
                        <td style={{ padding: '7px 10px', color: '#94a3b8' }}>{r.fila}</td>
                        <td style={{ padding: '7px 10px', fontWeight: 700, fontFamily: 'monospace' }}>{r.dni}</td>
                        <td style={{ padding: '7px 10px', color: '#0f172a' }}>{r.workerName}</td>
                        <td style={{ padding: '7px 10px', textAlign: 'center', color: '#334155' }}>{/^\d{4}-/.test(r.fecha) ? dmy(r.fecha) : r.fecha}</td>
                        <td style={{ padding: '7px 10px', textAlign: 'center', fontWeight: 700, color: '#16a34a' }}>
                          {r.hora_entrada.slice(0, 5)}
                        </td>
                        <td style={{ padding: '7px 10px', textAlign: 'center', fontWeight: 700, color: '#2563eb' }}>
                          {r.hora_salida ? r.hora_salida.slice(0, 5) : <span style={{ color: '#94a3b8', fontWeight: 500 }}>sin salida</span>}
                          {r.nextDay && <small style={{ display: 'block', color: '#64748b', fontWeight: 600 }}>día siguiente</small>}
                        </td>
                        <td style={{ padding: '7px 10px' }}>
                          {r.isValid ? (
                            <span style={{ color: '#16a34a', fontWeight: 700 }}>✓ Listo</span>
                          ) : (
                            <span style={{ color: '#dc2626', fontWeight: 700 }}>⚠ {r.validationError}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Pie de acciones */}
        <div style={{
          padding: '14px 24px',
          background: '#f8fafc',
          borderTop: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}>
          <button
            type="button"
            onClick={handleClose}
            className="outline-btn btn-sm"
            style={{ padding: '8px 16px', fontSize: 12, fontWeight: 700 }}
          >
            Cancelar
          </button>

          <button
            type="button"
            disabled={importing || validCount === 0}
            onClick={handleConfirmImport}
            className="primary-btn btn-sm"
            style={{
              background: validCount === 0 ? '#cbd5e1' : 'var(--navy)',
              padding: '9px 20px',
              fontSize: 12.5,
              fontWeight: 800,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              cursor: validCount === 0 ? 'not-allowed' : 'pointer'
            }}
          >
            {importing ? (
              <>
                <Loader2 className="spinner-icon" /> Importando datos...
              </>
            ) : (
              <>
                <CheckCircle2 style={{ width: 16, height: 16 }} />
                Confirmar e Importar ({validCount} marcaciones)
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
