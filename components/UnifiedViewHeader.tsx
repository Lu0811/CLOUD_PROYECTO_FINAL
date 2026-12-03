'use client'

import React, { useState, useRef, useEffect, useMemo } from 'react'
import { Search, User, X, Check, Users, Download, Upload } from 'lucide-react'
import { SectionHeading, SectionSummary } from './SectionSummary'
import { SyncClockButton } from './SyncClockButton'
import { ImportAttendanceModal, downloadAttendanceTemplate } from './ImportAttendanceModal'
import type { SectionSummaryData } from '@/services/summaryService'

export interface WorkerHeaderOption {
  id: string
  dni: string
  nombres?: string
  apellidos?: string
  name: string
  cargo?: string
  role?: string
  tipo_pago?: string
  paymentType?: string
  status?: string
  sueldo_mensual?: number
  tarifa_hora_regular?: number
}

const workerName = (e: WorkerHeaderOption) => e.name || `${e.nombres || ''} ${e.apellidos || ''}`.trim()
const isFixedSalary = (e?: WorkerHeaderOption | null) => e?.tipo_pago === 'SUELDO_FIJO' || e?.paymentType === 'SUELDO_FIJO'

/* ------------------------------------------------------------------ BUSCADOR */

interface WorkerSearchBarProps {
  employees: WorkerHeaderOption[]
  selectedWorkerId?: string
  onSelectWorker: (id: string) => void
  autoFocus?: boolean
}

/** Buscador de trabajadores por nombre, DNI o cargo. Se usa en todas las secciones. */
export function WorkerSearchBar({ employees, selectedWorkerId, onSelectWorker, autoFocus = false }: WorkerSearchBarProps) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(0)
  const boxRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const filtered = useMemo(() => {
    const q = query.toLowerCase().trim()
    if (!q) return employees
    return employees.filter(e =>
      workerName(e).toLowerCase().includes(q) ||
      (e.dni || '').toLowerCase().includes(q) ||
      (e.cargo || e.role || '').toLowerCase().includes(q)
    )
  }, [employees, query])

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus()
  }, [autoFocus])

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => setHighlight(0), [query])

  const select = (id: string) => {
    onSelectWorker(String(id))
    setQuery('')
    setOpen(false)
    inputRef.current?.blur()
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setOpen(true)
      setHighlight(h => Math.min(h + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlight(h => Math.max(h - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open && filtered[highlight]) select(filtered[highlight].id)
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div ref={boxRef} style={{ position: 'relative', width: '100%', maxWidth: 560 }}>
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        background: '#ffffff',
        border: `1.5px solid ${open ? '#0284c7' : '#cbd5e1'}`,
        borderRadius: 10,
        padding: '9px 14px',
        boxShadow: open ? '0 4px 14px rgba(2, 132, 199, 0.15)' : '0 1px 3px rgba(15, 23, 42, 0.04)',
        transition: 'border-color 0.15s ease, box-shadow 0.15s ease'
      }}>
        <Search style={{ width: 17, height: 17, color: '#0284c7', flexShrink: 0 }} />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={e => { setQuery(e.target.value); setOpen(true) }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Buscar trabajador por nombre, DNI o cargo..."
          aria-label="Buscar trabajador"
          role="combobox"
          aria-expanded={open}
          aria-controls="worker-search-results"
          style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', fontSize: 13.5, fontWeight: 600, color: '#0f172a', background: 'transparent' }}
        />
        {query && (
          <button type="button" onClick={() => { setQuery(''); inputRef.current?.focus() }} aria-label="Borrar búsqueda"
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 0, display: 'grid' }}>
            <X style={{ width: 15, height: 15 }} />
          </button>
        )}
      </div>

      {open && (
        <div id="worker-search-results" role="listbox" style={{
          position: 'absolute',
          top: 'calc(100% + 6px)',
          left: 0,
          right: 0,
          background: '#ffffff',
          border: '1.5px solid #cbd5e1',
          borderRadius: 10,
          boxShadow: '0 12px 32px rgba(0,0,0,0.16)',
          maxHeight: 320,
          overflowY: 'auto',
          zIndex: 9999
        }}>
          <div style={{ padding: '7px 12px', fontSize: 11, fontWeight: 800, color: '#64748b', background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
            {filtered.length} {filtered.length === 1 ? 'TRABAJADOR' : 'TRABAJADORES'}
          </div>
          {filtered.length === 0 ? (
            <div style={{ padding: 16, textAlign: 'center', fontSize: 12.5, color: '#64748b' }}>
              No se encontró ningún trabajador con &quot;<strong>{query}</strong>&quot;
            </div>
          ) : (
            filtered.map((emp, i) => {
              const isSelected = String(emp.id) === String(selectedWorkerId)
              const name = workerName(emp)
              const fixed = isFixedSalary(emp)
              return (
                <div
                  key={emp.id}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={e => e.preventDefault()}
                  onClick={() => select(emp.id)}
                  onMouseEnter={() => setHighlight(i)}
                  style={{
                    padding: '10px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    borderBottom: '1px solid #f1f5f9',
                    cursor: 'pointer',
                    background: i === highlight ? '#f1f5f9' : isSelected ? '#eff6ff' : '#ffffff'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <div style={{
                      width: 32, height: 32, borderRadius: 8, flexShrink: 0,
                      background: isSelected ? '#0284c7' : '#e2e8f0', color: isSelected ? '#ffffff' : '#334155',
                      display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 800
                    }}>
                      {name.slice(0, 2).toUpperCase()}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: '#102f50', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {name}
                        {emp.status && emp.status !== 'Activo' && (
                          <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 700, color: '#64748b' }}>(de baja)</span>
                        )}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        DNI {emp.dni} &bull; {emp.cargo || emp.role || 'Personal'} &bull;{' '}
                        <span style={{ fontWeight: 700, color: fixed ? '#0284c7' : '#b45309' }}>{fixed ? 'Sueldo Fijo' : 'Por Horas'}</span>
                      </div>
                    </div>
                  </div>
                  {isSelected && (
                    <span style={{ fontSize: 11, fontWeight: 800, color: '#0284c7', display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                      <Check style={{ width: 14, height: 14 }} /> Seleccionado
                    </span>
                  )}
                </div>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ INICIO VACÍO */

/** Pantalla inicial de cada sección: título, buscador y resumen, hasta elegir un trabajador. */
export function WorkerSelectPrompt({ section, employees, onSelectWorker }: { section: string; employees: WorkerHeaderOption[]; onSelectWorker: (id: string) => void }) {
  const [reloj, setReloj] = useState<SectionSummaryData['reloj'] | undefined>(undefined)
  const [refreshKey, setRefreshKey] = useState(0)
  const [showImport, setShowImport] = useState(false)
  const refresh = () => setRefreshKey(k => k + 1)
  const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, fontWeight: 700, whiteSpace: 'nowrap' }

  // Asistencia: acciones generales (para todos los trabajadores a la vez), en dos grupos:
  // primero el reloj (lo diario, junto a su estado) y luego Excel (respaldo).
  const attendanceActions = section === 'asistencia' ? (
    <>
      {reloj && (
        <>
          <SyncClockButton onSynced={refresh} />
          <span aria-hidden="true" style={{ width: 1, height: 26, background: '#cbd5e1', margin: '0 6px' }} />
        </>
      )}
      <button type="button" className="outline-btn btn-sm" style={btn} onClick={() => downloadAttendanceTemplate(employees)}
        title="Plantilla de Excel con todos los trabajadores activos, para cargar marcaciones a mano">
        <Download style={{ width: 14, height: 14 }} /> Plantilla
      </button>
      <button type="button" className="outline-btn btn-sm" style={btn} onClick={() => setShowImport(true)}
        title="Subir un Excel o CSV con las marcaciones de varios trabajadores">
        <Upload style={{ width: 14, height: 14 }} /> Importar asistencias
      </button>
    </>
  ) : undefined

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <SectionHeading section={section} reloj={reloj} action={attendanceActions} />
      {section === 'asistencia' && (
        <ImportAttendanceModal isOpen={showImport} onClose={() => setShowImport(false)} employees={employees as any} onSuccess={refresh} />
      )}
      <div>
        <WorkerSearchBar employees={employees} onSelectWorker={onSelectWorker} autoFocus />
        <p style={{ margin: '6px 2px 0', fontSize: 12, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 6 }}>
          <Users style={{ width: 13, height: 13 }} /> Busca un trabajador o elige uno desde el resumen.
        </p>
      </div>
      <SectionSummary section={section} onSelectWorker={onSelectWorker} onLoaded={d => setReloj(d.reloj)} refreshKey={refreshKey} />
    </div>
  )
}

/* ------------------------------------------------------------------ CABECERA */

interface UnifiedViewHeaderProps {
  employees: WorkerHeaderOption[]
  selectedWorkerId: string
  onSelectWorker: (id: string) => void
  /** Etiqueta extra junto a los datos del trabajador (p. ej. su saldo de tiempo). */
  workerBadge?: React.ReactNode
  children?: React.ReactNode
}

/** Buscador arriba (separado) y, debajo, la tarjeta del trabajador con los filtros y acciones de la vista. */
export function UnifiedViewHeader({ employees = [], selectedWorkerId, onSelectWorker, workerBadge, children }: UnifiedViewHeaderProps) {
  const activeWorker = useMemo(
    () => employees.find(e => String(e.id) === String(selectedWorkerId)) || null,
    [employees, selectedWorkerId]
  )
  const fixed = isFixedSalary(activeWorker)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <WorkerSearchBar employees={employees} selectedWorkerId={selectedWorkerId} onSelectWorker={onSelectWorker} />

      <div style={{
        background: '#ffffff',
        padding: '14px 20px',
        borderRadius: 12,
        border: '1px solid #e2e8f0',
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 16,
        flexWrap: 'wrap'
      }}>
        {/* TRABAJADOR SELECCIONADO */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 280px' }}>
          <div style={{
            width: 42, height: 42, borderRadius: 10, flexShrink: 0,
            background: 'linear-gradient(135deg, #102f50 0%, #1e4976 100%)', color: '#ffffff',
            display: 'grid', placeItems: 'center', boxShadow: '0 2px 6px rgba(16, 47, 80, 0.25)'
          }}>
            <User style={{ width: 22, height: 22 }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <div style={{ fontSize: 10, fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
              Trabajador seleccionado
            </div>
            <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {activeWorker ? workerName(activeWorker) : 'Sin seleccionar'}
            </div>
            {activeWorker && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, color: '#475569', fontWeight: 600, background: '#f1f5f9', padding: '1px 7px', borderRadius: 4, border: '1px solid #e2e8f0' }}>
                  DNI: <strong>{activeWorker.dni || '—'}</strong>
                </span>
                <span style={{
                  fontSize: 11, fontWeight: 700, padding: '1px 8px', borderRadius: 4,
                  background: fixed ? '#e0f2fe' : '#fef3c7', color: fixed ? '#0369a1' : '#b45309',
                  border: `1px solid ${fixed ? '#bae6fd' : '#fde68a'}`
                }}>
                  {fixed ? 'Sueldo Fijo' : 'Pago por Horas'}
                </span>
                {(activeWorker.cargo || activeWorker.role) && (
                  <span style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>&bull; {activeWorker.cargo || activeWorker.role}</span>
                )}
                {workerBadge}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onSelectWorker('')}
            title="Quitar selección y volver al buscador"
            aria-label="Quitar trabajador seleccionado"
            style={{ marginLeft: 4, background: 'transparent', border: '1px solid #e2e8f0', borderRadius: 6, color: '#94a3b8', cursor: 'pointer', padding: 4, display: 'grid', flexShrink: 0 }}
          >
            <X style={{ width: 14, height: 14 }} />
          </button>
        </div>

        {/* FILTROS Y ACCIONES DE CADA VISTA */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap', flex: '1 1 auto', minWidth: 0 }}>
          {children}
        </div>
      </div>
    </div>
  )
}
