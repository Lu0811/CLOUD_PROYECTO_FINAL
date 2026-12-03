'use client'

import { useEffect, useState } from 'react'
import { CalendarClock, Pencil, X } from 'lucide-react'
import { employeeService, type EmployeeData } from '@/services/employeeService'
import { FREQUENCY_LABEL, formatDmy, formatMoney, type PayFrequency } from '@/services/payrollService'
import { useToast } from '@/hooks/useToast'
import { useConfirm } from './ConfirmDialog'
import { RateGroupsEditor, toRateGroupInput, validateRateGroups, type RateGroupDraft } from './RateGroupsEditor'

const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

interface PanelProps {
  worker: EmployeeData
  onUpdated: () => void
}

/** Frecuencia de pago: vigente, historial y cambio desde una fecha. */
export function PayFrequencyPanel({ worker, onUpdated }: PanelProps) {
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  const isFixedSalary = worker.paymentType === 'SUELDO_FIJO'
  const current = worker.payFrequency || 'MENSUAL'
  const [editing, setEditing] = useState(false)
  const [frecuencia, setFrecuencia] = useState<PayFrequency>(current === 'MENSUAL' ? 'SEMANAL' : 'MENSUAL')
  const [fechaInicio, setFechaInicio] = useState(todayIso())
  const [motivo, setMotivo] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setError(null)
    if (!fechaInicio) return setError('Indica desde qué fecha aplica el cambio.')
    const ok = await confirm({
      title: 'Cambiar frecuencia de pago',
      message: <>Trabajador: <strong>{worker.name}</strong></>,
      details: [
        { label: 'Nueva frecuencia', value: FREQUENCY_LABEL[frecuencia], strong: true },
        { label: 'Desde', value: formatDmy(fechaInicio) }
      ],
      warning: 'La frecuencia anterior se aplica hasta el día previo. El historial se conserva.',
      confirmText: 'Cambiar frecuencia'
    })
    if (!ok) return
    setSaving(true)
    try {
      await employeeService.changePayFrequency(worker.id, { frecuencia, fecha_inicio: fechaInicio, motivo: motivo.trim() || undefined })
      toast.success('Frecuencia de pago actualizada')
      setEditing(false)
      setMotivo('')
      onUpdated()
    } catch (err: any) {
      setError(err.message || 'No se pudo cambiar la frecuencia')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="ui-card">
      {confirmDialog}
      <div className="ui-card-head">
        <div>
          <h3>Frecuencia de pago</h3>
          <div className="ui-subtle" style={{ marginTop: 4 }}>
            Independiente de la modalidad. {isFixedSalary ? 'Los trabajadores con sueldo fijo se pagan mensualmente.' : 'Semanal: de lunes a domingo.'}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <span className="ui-chip">{FREQUENCY_LABEL[current]}</span>
          {!isFixedSalary && !editing && (
            <button type="button" className="ui-btn" onClick={() => setEditing(true)}><CalendarClock /> Cambiar</button>
          )}
        </div>
      </div>

      {editing && (
        <div className="ui-card-body" style={{ borderBottom: '1px solid var(--line)' }}>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="ui-field">
              <label className="ui-label" htmlFor="freq-new">Nueva frecuencia</label>
              <select id="freq-new" className="ui-select" value={frecuencia} onChange={e => setFrecuencia(e.target.value as PayFrequency)}>
                <option value="SEMANAL">Semanal</option>
                <option value="MENSUAL">Mensual</option>
              </select>
            </div>
            <div className="ui-field">
              <label className="ui-label" htmlFor="freq-date">Aplica desde</label>
              <input id="freq-date" type="date" className="ui-input" value={fechaInicio} onChange={e => setFechaInicio(e.target.value)} />
            </div>
            <div className="ui-field grow">
              <label className="ui-label" htmlFor="freq-reason">Motivo (opcional)</label>
              <input id="freq-reason" className="ui-input" maxLength={255} value={motivo} onChange={e => setMotivo(e.target.value)} placeholder="Ej. acuerdo con el trabajador" />
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="ui-btn ghost" onClick={() => { setEditing(false); setError(null) }} disabled={saving}><X /> Cancelar</button>
              <button type="button" className="ui-btn primary" onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar cambio'}</button>
            </div>
          </div>
          <p className="ui-subtle" style={{ margin: '10px 0 0' }}>
            Debe ser posterior al último período pagado. Si la fecha cae a mitad de semana o de mes, ese período se divide: no quedan días sin pagar ni días pagados dos veces.
          </p>
          {error && <div className="ui-alert bad" role="alert" style={{ marginTop: 10 }}>{error}</div>}
        </div>
      )}

      <div className="ui-card-body">
        <table className="ui-table">
          <thead><tr><th>Frecuencia</th><th>Desde</th><th>Hasta</th><th>Motivo</th><th>Registrado por</th></tr></thead>
          <tbody>
            {(worker.payFrequencyHistory || []).length === 0 ? (
              <tr><td colSpan={5} className="muted">Sin historial.</td></tr>
            ) : (worker.payFrequencyHistory || []).map(s => (
              <tr key={s.id}>
                <td>{FREQUENCY_LABEL[s.frecuencia]}</td>
                <td>{formatDmy(s.fecha_inicio)}</td>
                <td>{s.fecha_fin ? formatDmy(s.fecha_fin) : <span className="ui-chip ok">Vigente</span>}</td>
                <td className="muted">{s.motivo || '—'}</td>
                <td className="muted">{s.creado_por}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** Tarifas por hora agrupadas por días de la semana (solo trabajadores por horas). */
export function RateSchedulePanel({ worker, onUpdated }: PanelProps) {
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  const schedule = worker.rateSchedule
  const [editing, setEditing] = useState(false)
  const [groups, setGroups] = useState<RateGroupDraft[]>([])
  const [fechaInicio, setFechaInicio] = useState(todayIso())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!editing) return
    const current = schedule?.grupos || []
    setGroups(current.length ? current.map(g => ({ dias: g.dias, tarifa: g.tarifa.toFixed(2) })) : [{ dias: ['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB', 'DOM'], tarifa: '' }])
    setFechaInicio(todayIso())
    setError(null)
  }, [editing, schedule])

  const save = async () => {
    const problem = validateRateGroups(groups)
    if (problem) return setError(problem)
    if (!fechaInicio) return setError('Indica desde qué fecha aplican las nuevas tarifas.')
    const ok = await confirm({
      title: 'Guardar tarifas',
      message: <>Tarifas de <strong>{worker.name}</strong> desde el <strong>{formatDmy(fechaInicio)}</strong>:</>,
      details: toRateGroupInput(groups).map(g => ({ label: g.dias.join(', '), value: `${formatMoney(g.tarifa)} / h` })),
      warning: 'Las tarifas anteriores se conservan en el historial.',
      confirmText: 'Guardar tarifas'
    })
    if (!ok) return
    setSaving(true)
    setError(null)
    try {
      await employeeService.saveRateSchedule(worker.id, { fecha_inicio: fechaInicio, grupos: toRateGroupInput(groups) })
      toast.success('Tarifas por día actualizadas')
      setEditing(false)
      onUpdated()
    } catch (err: any) {
      setError(err.message || 'No se pudieron guardar las tarifas')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="ui-card">
      {confirmDialog}
      <div className="ui-card-head">
        <div>
          <h3>Tarifas por hora según el día</h3>
          <div className="ui-subtle" style={{ marginTop: 4 }}>Agrupa los días que se pagan igual. Cada día de la semana necesita una tarifa.</div>
        </div>
        {!editing && (
          <button type="button" className="ui-btn" onClick={() => setEditing(true)}><Pencil /> Editar tarifas</button>
        )}
      </div>

      <div className="ui-card-body">
        {editing ? (
          <div className="ui-stack">
            <RateGroupsEditor value={groups} onChange={setGroups} disabled={saving} />
            <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <div className="ui-field">
                <label className="ui-label" htmlFor="rates-date">Aplican desde</label>
                <input id="rates-date" type="date" className="ui-input" value={fechaInicio} onChange={e => setFechaInicio(e.target.value)} />
              </div>
              <p className="ui-subtle" style={{ margin: 0, flex: 1, minWidth: 220 }}>
                No se pueden cambiar tarifas de días que ya fueron pagados.
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="ui-btn ghost" onClick={() => setEditing(false)} disabled={saving}><X /> Cancelar</button>
                <button type="button" className="ui-btn primary" onClick={save} disabled={saving}>{saving ? 'Guardando…' : 'Guardar tarifas'}</button>
              </div>
            </div>
            {error && <div className="ui-alert bad" role="alert">{error}</div>}
          </div>
        ) : (
          <>
            {schedule && schedule.diasSinTarifa.length > 0 && (
              <div className="ui-alert warn" style={{ marginBottom: 12 }}>
                Hay días sin tarifa vigente. Las horas trabajadas en esos días no podrán pagarse hasta configurarlos.
              </div>
            )}
            <table className="ui-table">
              <thead><tr><th>Días</th><th className="num">Tarifa por hora</th><th>Vigente desde</th></tr></thead>
              <tbody>
                {(schedule?.grupos || []).length === 0 ? (
                  <tr><td colSpan={3} className="muted">Sin tarifas configuradas.</td></tr>
                ) : schedule!.grupos.map((g, i) => (
                  <tr key={i}>
                    <td>{g.descripcion}</td>
                    <td className="num">{formatMoney(g.tarifa)}</td>
                    <td className="muted">{formatDmy(g.desde)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {(schedule?.historial || []).some(h => h.hasta) && (
              <details style={{ marginTop: 12 }}>
                <summary className="ui-subtle" style={{ cursor: 'pointer' }}>Ver historial de tarifas</summary>
                <table className="ui-table" style={{ marginTop: 8 }}>
                  <thead><tr><th>Días</th><th className="num">Tarifa</th><th>Desde</th><th>Hasta</th></tr></thead>
                  <tbody>
                    {schedule!.historial.map(h => (
                      <tr key={h.id}>
                        <td>{h.descripcion}</td>
                        <td className="num">{formatMoney(h.tarifa)}</td>
                        <td>{formatDmy(h.desde)}</td>
                        <td>{h.hasta ? formatDmy(h.hasta) : 'Vigente'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  )
}
