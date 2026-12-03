'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { Sparkles, Plus, CalendarDays, RefreshCw, CheckCircle2, Clock3 } from 'lucide-react'
import { extraWorkService, ExtraWorkItem } from '@/services/extraWorkService'
import { UnifiedViewHeader } from './UnifiedViewHeader'
import { ConceptCombobox, conceptKey, type CatalogItem } from './ConceptCombobox'
import { PrefillBanner } from './PrefillBanner'
import type { FormPrefill } from '@/utils/formPrefill'
import { LoadingState, EmptyState, ErrorState } from './FeedbackStates'

interface ExtraWorksViewProps {
  workerId: string
  employees?: any[]
  onSelectWorker?: (id: string) => void
  onSuccess?: () => void
  /** Datos sugeridos para llenar el formulario (no se guardan solos). */
  prefill?: FormPrefill | null
  onPrefillUsed?: () => void
  onBack?: () => void
}

const MONTHS = [
  { num: 0, name: 'Todos los meses del año' },
  { num: 1, name: 'Enero' },
  { num: 2, name: 'Febrero' },
  { num: 3, name: 'Marzo' },
  { num: 4, name: 'Abril' },
  { num: 5, name: 'Mayo' },
  { num: 6, name: 'Junio' },
  { num: 7, name: 'Julio' },
  { num: 8, name: 'Agosto' },
  { num: 9, name: 'Setiembre' },
  { num: 10, name: 'Octubre' },
  { num: 11, name: 'Noviembre' },
  { num: 12, name: 'Diciembre' }
]

export function ExtraWorksView({
  workerId,
  employees = [],
  onSelectWorker,
  onSuccess,
  prefill,
  onPrefillUsed,
  onBack
}: ExtraWorksViewProps) {
  const [selectedWorkerId, setSelectedWorkerId] = useState(workerId)
  // Default to 0 (Todos los meses) para que nunca se oculte un trabajo recién agregado
  const [selectedMonth, setSelectedMonth] = useState<number>(0)
  const [selectedYear, setSelectedYear] = useState<number>(2026)
  const [works, setWorks] = useState<ExtraWorkItem[]>([])
  const [catalog, setCatalog] = useState<any[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)

  // Formulario para registrar trabajo extra
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>('1')
  const [customPrice, setCustomPrice] = useState<number>(105)
  // Por defecto la fecha de hoy (según esta PC); la persona puede cambiarla.
  const [workDate, setWorkDate] = useState<string>(() => {
    const d = new Date()
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  const [observation, setObservation] = useState<string>('')
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [formMsg, setFormMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null)

  useEffect(() => {
    if (workerId) {
      setSelectedWorkerId(workerId)
    }
  }, [workerId])

  // Cargar catálogo oficial de 45 conceptos desde MySQL
  useEffect(() => {
    extraWorkService.getCatalog().then(cats => {
      if (cats && cats.length > 0) {
        setCatalog(cats)
        setSelectedCatalogId(String(cats[0].id))
        setCustomPrice(Number(cats[0].precio_actual) || 105)
      }
    }).catch(err => {
      console.warn('Error al cargar catálogo:', err)
    })
  }, [])

  const loadExtraWorks = useCallback(async () => {
    if (!selectedWorkerId) return
    setLoading(true)
    setError(null)
    try {
      const data = await extraWorkService.getAll({
        trabajador_id: selectedWorkerId,
        mes: selectedMonth === 0 ? 'ALL' : selectedMonth,
        anio: selectedYear
      })
      setWorks(data)
    } catch (err: any) {
      setError(err.message || 'Error al cargar historial de trabajos extras')
    } finally {
      setLoading(false)
    }
  }, [selectedWorkerId, selectedMonth, selectedYear])

  useEffect(() => {
    loadExtraWorks()
  }, [loadExtraWorks])

  const handleWorkerChange = (newId: string) => {
    setSelectedWorkerId(newId)
    onSelectWorker?.(newId)
  }

  // Cuando el usuario elige un concepto, solo muestra el nombre del concepto,
  // y auto-rellena el campo 'Monto a pagar' con el precio de referencia
  const handleCatalogSelect = (item: CatalogItem) => {
    setSelectedCatalogId(String(item.id))
    setCustomPrice(Number(item.precio_actual) || 0)
  }

  // Concepto nuevo escrito por la persona: se guarda en el catálogo con el monto indicado.
  const handleCatalogCreate = async (nombre: string): Promise<CatalogItem> => {
    if (!(customPrice > 0)) throw new Error('Primero indica el monto a pagar: se usará como precio de referencia del nuevo concepto.')
    const item = await extraWorkService.createCatalogItem({ nombre, precio: customPrice })
    setCatalog(prev => [...prev, item].sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es')))
    return item
  }

  // Datos sugeridos desde otra pantalla (p. ej. tiempo de más en Liquidación de Pago).
  const [prefillNote, setPrefillNote] = useState<string | null>(null)
  useEffect(() => {
    if (!prefill || !catalog.length) return
    let cancelled = false
    ;(async () => {
      let item = catalog.find(c => conceptKey(c.nombre) === conceptKey(prefill.concepto))
      if (!item) {
        try {
          item = await extraWorkService.createCatalogItem({ nombre: prefill.concepto, precio: prefill.monto })
          setCatalog(prev => [...prev, item].sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), 'es')))
        } catch (err: any) {
          item = err?.details?.id ? catalog.find(c => String(c.id) === String(err.details.id)) : undefined
        }
      }
      if (cancelled) return
      if (item) setSelectedCatalogId(String(item.id))
      setCustomPrice(prefill.monto)
      setWorkDate(prefill.fecha)
      setObservation(prefill.observacion)
      setPrefillNote(prefill.motivo)
      onPrefillUsed?.()
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill, catalog.length])

  const handleRegisterWork = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setFormMsg(null)
    try {
      await extraWorkService.register({
        trabajador_id: selectedWorkerId,
        trabajo_id: selectedCatalogId,
        fecha: workDate,
        observacion: observation,
        precio_aplicado: customPrice
      })

      const selectedItem = catalog.find(c => String(c.id) === selectedCatalogId)
      const conceptName = selectedItem?.nombre || 'Trabajo extra'

      setFormMsg({
        type: 'success',
        text: `✓ ¡Registrado con éxito! Concepto: ${conceptName} &bull; S/ ${customPrice.toFixed(2)}`
      })
      setObservation('')
      setPrefillNote(null)

      // Recargar de inmediato desde MySQL para que aparezca en la tabla
      await loadExtraWorks()
      onSuccess?.()
    } catch (err: any) {
      setFormMsg({ type: 'error', text: err.message || 'Error al guardar trabajo extra en la base de datos' })
    } finally {
      setSubmitting(false)
    }
  }

  const selectedEmployee = useMemo(() => {
    return employees.find(e => String(e.id) === String(selectedWorkerId))
  }, [employees, selectedWorkerId])

  const totalMonto = useMemo(() => {
    return works.reduce((sum, w) => sum + (w.rawPrice || 0), 0)
  }, [works])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* BARRA SUPERIOR CON BUSCADOR DE TRABAJADOR Y FILTRO DE MES */}
      <UnifiedViewHeader
        employees={employees}
        selectedWorkerId={selectedWorkerId}
        onSelectWorker={handleWorkerChange}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <CalendarDays style={{ width: 15, height: 15, color: 'var(--navy)' }} />
          <select
            value={selectedMonth}
            onChange={e => setSelectedMonth(Number(e.target.value))}
            style={{
              padding: '7px 12px',
              borderRadius: 8,
              border: '1.5px solid #cbd5e1',
              fontSize: 12.5,
              fontWeight: 700,
              color: 'var(--navy)',
              background: '#f8fafc',
              cursor: 'pointer'
            }}
          >
            {MONTHS.map(m => (
              <option key={m.num} value={m.num}>
                {m.name} {m.num > 0 ? '2026' : ''}
              </option>
            ))}
          </select>
        </div>

        <button
          onClick={loadExtraWorks}
          className="outline-btn btn-sm"
          title="Recargar historial desde la base de datos"
          style={{ padding: '7px 12px', borderRadius: 8 }}
        >
          <RefreshCw style={{ width: 14, height: 14 }} />
        </button>
      </UnifiedViewHeader>

      {/* SECCIÓN 1: FORMULARIO DIRECTO Y FÁCIL PARA REGISTRAR TRABAJO EXTRA */}
      <div style={{
        background: '#ffffff',
        padding: '18px 22px',
        borderRadius: 10,
        boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
        border: '1.5px solid #cbd5e1'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <Sparkles style={{ width: 18, height: 18, color: '#0284c7' }} />
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 900, color: 'var(--navy)' }}>
            Agregar Trabajo Extra para: <span style={{ color: '#0284c7' }}>{selectedEmployee ? `${selectedEmployee.nombres} ${selectedEmployee.apellidos}` : 'Trabajador'}</span>
          </h3>
        </div>

        {prefillNote && <PrefillBanner motivo={prefillNote} onBack={onBack} />}

        {formMsg && (
          <div
            dangerouslySetInnerHTML={{ __html: formMsg.text }}
            style={{
              padding: '10px 14px',
              borderRadius: 6,
              marginBottom: 14,
              fontSize: 13,
              fontWeight: 800,
              background: formMsg.type === 'success' ? '#dcfce7' : '#fee2e2',
              color: formMsg.type === 'success' ? '#166534' : '#991b1b',
              border: `1.5px solid ${formMsg.type === 'success' ? '#86efac' : '#fca5a5'}`
            }}
          />
        )}

        <form onSubmit={handleRegisterWork} style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 14,
          alignItems: 'flex-end'
        }}>
          {/* CONCEPTO: SOLO MUESTRA EL CONCEPTO (SIN MONTO EN LA LISTA) */}
          <div style={{ gridColumn: 'span 1' }}>
            <label style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--navy)', display: 'block', marginBottom: 5 }}>
              Concepto del Trabajo:
            </label>
            <ConceptCombobox
              catalog={catalog}
              selectedId={selectedCatalogId}
              onSelect={handleCatalogSelect}
              onCreate={handleCatalogCreate}
            />
          </div>

          {/* MONTO: CAMPO DEDICADO QUE SE AUTO-RELLENA CON EL PRECIO REFERENCIAL */}
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--navy)', display: 'block', marginBottom: 5 }}>
              Monto a Pagar (S/.):
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontWeight: 800, color: 'var(--navy)' }}>S/</span>
              <input
                type="number"
                step="0.01"
                value={customPrice}
                onChange={e => setCustomPrice(Number(e.target.value))}
                required
                min="1"
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: 6,
                  border: '1.5px solid #cbd5e1',
                  fontSize: 14,
                  fontWeight: 800,
                  color: '#166534',
                  background: '#ffffff'
                }}
              />
            </div>
          </div>

          {/* FECHA */}
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--navy)', display: 'block', marginBottom: 5 }}>
              Fecha Realizada:
            </label>
            <input
              type="date"
              value={workDate}
              onChange={e => setWorkDate(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '8px 10px',
                borderRadius: 6,
                border: '1.5px solid #cbd5e1',
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--navy)'
              }}
            />
          </div>

          {/* OBSERVACIÓN */}
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--navy)', display: 'block', marginBottom: 5 }}>
              Observación (Opcional):
            </label>
            <input
              type="text"
              placeholder="Ej: Turno tarde, apoyo piscina"
              value={observation}
              onChange={e => setObservation(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: 6,
                border: '1.5px solid #cbd5e1',
                fontSize: 13
              }}
            />
          </div>

          {/* BOTÓN GUARDAR */}
          <div>
            <button
              type="submit"
              disabled={submitting}
              className="primary-btn"
              style={{
                width: '100%',
                background: '#102f50',
                padding: '9px 16px',
                fontSize: 13,
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                boxShadow: '0 2px 6px rgba(16,47,80,0.2)'
              }}
            >
              <Plus style={{ width: 16, height: 16 }} />
              {submitting ? 'Guardando...' : 'Guardar Trabajo Extra'}
            </button>
          </div>
        </form>
      </div>

      {/* TARJETAS RESUMEN KPIS */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: 12
      }}>
        <div className="timesheet-kpi-card accent-navy">
          <span>Total Trabajos Registrados</span>
          <strong style={{ fontSize: 22 }}>{works.length}</strong>
          <small>{selectedMonth === 0 ? 'En todo el año 2026' : `En ${MONTHS.find(m => m.num === selectedMonth)?.name}`}</small>
        </div>
        <div className="timesheet-kpi-card accent-mint">
          <span>Monto Total a Pagar por Extras</span>
          <strong style={{ fontSize: 22, color: '#166534' }}>
            S/ {totalMonto.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </strong>
          <small>Suma directa a la liquidación del trabajador</small>
        </div>
      </div>

      {/* HISTORIAL DE TRABAJOS EXTRAS */}
      <div style={{
        background: '#ffffff',
        borderRadius: 10,
        boxShadow: '0 2px 10px rgba(0,0,0,0.05)',
        border: '1px solid #e2e8f0',
        overflow: 'hidden'
      }}>
        <div style={{
          padding: '12px 18px',
          background: '#f8fafc',
          borderBottom: '1px solid #e2e8f0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between'
        }}>
          <strong style={{ color: 'var(--navy)', fontSize: 13 }}>
            Historial de Trabajos Extras &bull; {selectedMonth === 0 ? 'Año 2026' : `${MONTHS.find(m => m.num === selectedMonth)?.name} 2026`}
          </strong>
          <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 700 }}>
            {works.length} {works.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {loading ? (
          <LoadingState message="Cargando historial de trabajos extras desde la base de datos..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadExtraWorks} />
        ) : works.length === 0 ? (
          <EmptyState
            title="Sin trabajos extras registrados"
            description="Utiliza el formulario de arriba para agregar un trabajo extra. Aparecerá aquí de inmediato."
          />
        ) : (
          <div className="table-wrap" style={{ margin: 0 }}>
            <table>
              <thead>
                <tr style={{ background: '#102f50', color: '#ffffff' }}>
                  <th style={{ padding: '10px 14px', width: '130px' }}>FECHA</th>
                  <th style={{ padding: '10px 14px' }}>CONCEPTO DE LIMPIEZA</th>
                  <th style={{ padding: '10px 14px', width: '140px', textAlign: 'right' }}>MONTO (S/.)</th>
                  <th style={{ padding: '10px 14px', width: '130px', textAlign: 'center' }}>ESTADO</th>
                  <th style={{ padding: '10px 14px' }}>OBSERVACIÓN</th>
                </tr>
              </thead>
              <tbody>
                {works.map((w, idx) => (
                  <tr key={w.id || idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ fontWeight: 700, color: 'var(--navy)' }}>{w.date}</td>
                    <td style={{ fontWeight: 800, color: '#0f172a' }}>{w.work}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: '#166534', fontSize: 14 }}>
                      {w.price}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span style={{
                        padding: '3px 8px',
                        borderRadius: 4,
                        fontSize: 11,
                        fontWeight: 700,
                        background: '#dcfce7',
                        color: '#166534'
                      }}>
                        {w.status || 'Registrado'}
                      </span>
                    </td>
                    <td style={{ color: 'var(--muted)', fontSize: 12 }}>
                      {w.observation || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
