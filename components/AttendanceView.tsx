'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { CalendarDays, RefreshCw, Plus, Pencil, Trash2, LockKeyhole } from 'lucide-react'
import { attendanceService, AttendanceRecord } from '@/services/attendanceService'
import { UnifiedViewHeader } from './UnifiedViewHeader'
import { MonthPicker, MONTH_NAMES, currentYearMonth } from './MonthPicker'
import { LoadingState, EmptyState, ErrorState } from './FeedbackStates'
import { SyncClockButton } from './SyncClockButton'
import { AttendanceFormDialog, type AttendanceDraft } from './AttendanceFormDialog'
import { useConfirm } from './ConfirmDialog'
import { useToast } from './Toast'

interface AttendanceViewProps {
  workerId: string
  employees?: any[]
  onSelectWorker?: (id: string) => void
}

/** "05/03/2026" → "2026-03-05" */
const dmyToIso = (dmy: string) => (/^\d{2}\/\d{2}\/\d{4}$/.test(dmy) ? `${dmy.slice(6)}-${dmy.slice(3, 5)}-${dmy.slice(0, 2)}` : '')
const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const STATUS_STYLE: Record<string, { label: string; bg: string; color: string }> = {
  Completa: { label: 'Completa', bg: '#dcfce7', color: '#166534' },
  Incompleta: { label: 'Sin salida', bg: '#fef3c7', color: '#92400e' },
  Revisar: { label: 'Menos de 7 h', bg: '#f1f5f9', color: '#475569' }
}
const ORIGIN_LABEL: Record<string, string> = { BIOMETRICO: 'Reloj', IMPORTACION: 'Excel', MANUAL: 'A mano' }

export function AttendanceView({
  workerId,
  employees = [],
  onSelectWorker
}: AttendanceViewProps) {
  const toast = useToast()
  const [, confirmDialog, askReasonDialog] = useConfirm()
  const [draft, setDraft] = useState<AttendanceDraft | null>(null)
  const [selectedWorkerId, setSelectedWorkerId] = useState(workerId)
  // Mismo selector que Tareo Personal: por defecto el mes actual, sin meses futuros.
  const [selectedYear, setSelectedYear] = useState<number>(() => currentYearMonth().year)
  const [selectedMonths, setSelectedMonths] = useState<number[]>(() => [currentYearMonth().month])
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (workerId) {
      setSelectedWorkerId(workerId)
    }
  }, [workerId])

  const selectedEmployee = useMemo(() => {
    return employees.find(e => String(e.id) === String(selectedWorkerId))
  }, [employees, selectedWorkerId])

  const loadAttendance = useCallback(async () => {
    if (!selectedWorkerId) return
    setLoading(true)
    setError(null)
    try {
      // Un pedido por mes; se muestran del más reciente al más antiguo.
      const byMonth = await Promise.all(
        [...selectedMonths].sort((a, b) => b - a).map(mes =>
          attendanceService.getAll({ trabajador_id: selectedWorkerId, mes, anio: selectedYear })
        )
      )
      setRecords(byMonth.flat())
    } catch (err: any) {
      setError(err.message || 'Error al cargar asistencias')
    } finally {
      setLoading(false)
    }
  }, [selectedWorkerId, selectedMonths, selectedYear])

  useEffect(() => {
    loadAttendance()
  }, [loadAttendance])

  const handleDelete = async (r: AttendanceRecord) => {
    const motivo = await askReasonDialog({
      title: 'Eliminar asistencia',
      message: <>Se eliminará la asistencia del <strong>{r.date}</strong> ({r.entry} – {r.exit}).</>,
      warning: 'Solo para registros hechos por error. Queda en el historial de cambios con tu usuario y el motivo.',
      reason: { label: 'Motivo', placeholder: 'Ej.: se registró dos veces', minLength: 5 },
      confirmText: 'Eliminar',
      tone: 'danger'
    })
    if (motivo == null) return
    try {
      await attendanceService.remove(r.id, motivo)
      toast.success('Asistencia eliminada')
      loadAttendance()
    } catch (err: any) {
      toast.error(err.message || 'No se pudo eliminar la asistencia')
    }
  }

  const handleWorkerChange = (newId: string) => {
    setSelectedWorkerId(newId)
    onSelectWorker?.(newId)
  }

  const periodLabel = selectedMonths.length === 1
    ? `${MONTH_NAMES[selectedMonths[0] - 1].name} ${selectedYear}`
    : `${selectedMonths.length} meses de ${selectedYear}`

  // Cómputo de métricas del mes
  const metrics = useMemo(() => {
    const totalDays = records.length
    let totalMinutes = 0
    records.forEach(r => {
      if (r.hours) {
        const [h, m] = r.hours.split(':').map(Number)
        if (!isNaN(h) && !isNaN(m)) {
          totalMinutes += h * 60 + m
        }
      }
    })
    const totalHours = Math.floor(totalMinutes / 60)
    const remMins = totalMinutes % 60
    const totalHoursString = `${totalHours.toString().padStart(2, '0')}:${remMins.toString().padStart(2, '0')}`

    return { totalDays, totalHoursString }
  }, [records])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* BARRA SUPERIOR UNIFICADA: BUSCADOR DE TRABAJADOR + SELECTOR DE MES */}
      <UnifiedViewHeader
        employees={employees}
        selectedWorkerId={selectedWorkerId}
        onSelectWorker={handleWorkerChange}
      >
        <MonthPicker
          year={selectedYear}
          months={selectedMonths}
          onChange={(year, months) => {
            setSelectedYear(year)
            setSelectedMonths(months)
          }}
        />

        <button
          onClick={loadAttendance}
          className="outline-btn btn-sm"
          title="Recargar asistencia"
          style={{ padding: '8px 12px', borderRadius: 8 }}
        >
          <RefreshCw style={{ width: 14, height: 14 }} />
        </button>

        <SyncClockButton onSynced={loadAttendance} />

        <button
          type="button"
          onClick={() => setDraft({ fecha: todayIso(), entrada: '', salida: '', observacion: '' })}
          className="primary-btn btn-sm"
          title="Agregar una asistencia que no se marcó en el reloj"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', fontSize: 12, fontWeight: 700, borderRadius: 8 }}
        >
          <Plus style={{ width: 14, height: 14 }} /> Agregar asistencia
        </button>
      </UnifiedViewHeader>
      {confirmDialog}

      {/* TABLA DETALLADA DE ASISTENCIAS */}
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CalendarDays style={{ width: 16, height: 16, color: 'var(--navy)' }} />
            <strong style={{ color: 'var(--navy)', fontSize: 13 }}>
              Registro Cronológico de Marcaciones &bull; {periodLabel}
            </strong>
          </div>
          <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>
            {records.length} {records.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {loading ? (
          <LoadingState message="Cargando marcaciones de asistencia..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadAttendance} />
        ) : records.length === 0 ? (
          <EmptyState
            title={`Sin marcaciones en ${periodLabel}`}
            description="No hay asistencias de este trabajador en ese período. Si acaba de marcar en el reloj, espera un minuto y pulsa Actualizar."
          />
        ) : (
        <div className="table-wrap" style={{ margin: 0 }}>
            <table>
              <thead>
                <tr style={{ background: '#102f50', color: '#ffffff' }}>
                  <th style={{ padding: '10px 14px', width: '130px' }}>FECHA</th>
                  <th style={{ padding: '10px 14px', width: '140px' }}>HORA ENTRADA</th>
                  <th style={{ padding: '10px 14px', width: '140px' }}>HORA SALIDA</th>
                  <th style={{ padding: '10px 14px', width: '140px', textAlign: 'center' }}>TOTAL HORAS DÍA</th>
                  <th style={{ padding: '10px 14px', width: '120px', textAlign: 'center' }}>ESTADO</th>
                  <th style={{ padding: '10px 14px' }}>OBSERVACIÓN</th>
                  <th style={{ padding: '10px 14px', width: '190px' }}></th>
                </tr>
              </thead>
              <tbody>
                {records.map((r: any, idx) => (
                  <tr key={r.id || idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ fontWeight: 700, color: 'var(--navy)' }}>{r.date}</td>
                    <td style={{ fontFamily: 'monospace', fontWeight: 600, color: '#166534' }}>{r.entry || '—'}</td>
                    <td style={{ fontFamily: 'monospace', fontWeight: 600, color: '#991b1b' }}>{r.exit || '—'}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span style={{
                        background: '#e0f2fe',
                        color: '#0369a1',
                        padding: '3px 10px',
                        borderRadius: 6,
                        fontFamily: 'monospace',
                        fontWeight: 800,
                        fontSize: 13
                      }}>
                        {r.hours}
                      </span>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {(() => {
                        const st = STATUS_STYLE[r.status] || { label: r.status || '—', bg: '#f1f5f9', color: '#475569' }
                        return <span style={{ padding: '3px 8px', borderRadius: 4, fontSize: 11, fontWeight: 700, background: st.bg, color: st.color }}>{st.label}</span>
                      })()}
                      {r.origin && <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 3 }}>{ORIGIN_LABEL[r.origin] || r.origin}</div>}
                    </td>
                    <td style={{ color: 'var(--muted)', fontSize: 12, whiteSpace: 'normal' }}>
                      {r.observation || '—'}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {r.locked ? (
                        <span title="Este día ya fue pagado: no se puede corregir" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, color: '#9a3412' }}>
                          <LockKeyhole style={{ width: 12, height: 12 }} /> Pagado
                        </span>
                      ) : (
                        <>
                          <button type="button" className="ui-btn ghost" style={{ height: 28, padding: '0 8px', fontSize: 12, ...(r.status === 'Incompleta' ? { color: '#92400e', fontWeight: 800 } : {}) }}
                            onClick={() => setDraft({ id: r.id, fecha: dmyToIso(r.date), entrada: r.entry === '—' ? '' : r.entry, salida: r.exit === '—' ? '' : r.exit, observacion: r.observation || '' })}>
                            <Pencil /> {r.status === 'Incompleta' ? 'Completar salida' : 'Corregir'}
                          </button>
                          <button type="button" className="ui-btn ghost" title="Eliminar (registrada por error)" style={{ height: 28, padding: '0 6px', color: 'var(--bad)' }}
                            onClick={() => handleDelete(r)}>
                            <Trash2 />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {draft && (
        <AttendanceFormDialog
          workerId={selectedWorkerId}
          workerName={selectedEmployee?.name || ''}
          draft={draft}
          onClose={() => setDraft(null)}
          onSaved={() => { setDraft(null); loadAttendance() }}
        />
      )}
    </div>
  )
}
