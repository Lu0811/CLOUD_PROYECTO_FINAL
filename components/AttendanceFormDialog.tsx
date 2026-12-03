'use client'

import { useState } from 'react'
import { Loader2, Moon, X } from 'lucide-react'
import { attendanceService } from '@/services/attendanceService'
import { useToast } from './Toast'

// Agregar una asistencia que no se marcó, o corregir una existente (p. ej. la salida
// olvidada). Corregir pide motivo: queda en la auditoría con quién lo hizo.

export interface AttendanceDraft {
  id?: string
  fecha: string
  entrada: string
  salida: string
  observacion: string
}

const todayLocal = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))

export function AttendanceFormDialog({ workerId, workerName, draft, onClose, onSaved }: {
  workerId: string; workerName: string; draft: AttendanceDraft; onClose: () => void; onSaved: () => void
}) {
  const toast = useToast()
  const editing = Boolean(draft.id)
  const [form, setForm] = useState({ ...draft, motivo: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const minutes = form.entrada && form.salida ? (toMin(form.salida) - toMin(form.entrada) + 1440) % 1440 : null
  const nextDay = Boolean(form.entrada && form.salida && toMin(form.salida) < toMin(form.entrada))
  const problem =
    !form.fecha ? 'Indica la fecha.'
      : form.fecha > todayLocal() ? 'La fecha no puede ser futura.'
        : !form.entrada ? 'Indica la hora de entrada.'
          : minutes === 0 ? 'La entrada y la salida son iguales.'
            : minutes != null && minutes > 16 * 60 ? 'El turno pasaría de 16 horas: revisa las horas.'
              : editing && form.motivo.trim().length < 5 ? 'Escribe el motivo del cambio (mínimo 5 caracteres).'
                : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (problem) { setError(problem); return }
    setSaving(true)
    setError('')
    try {
      if (editing && draft.id) {
        await attendanceService.update(draft.id, {
          fecha: form.fecha, hora_entrada: form.entrada, hora_salida: form.salida || null,
          observacion: form.observacion, motivo: form.motivo
        })
        toast.success('Asistencia corregida')
      } else {
        await attendanceService.register({
          trabajador_id: workerId, fecha: form.fecha, hora_entrada: form.entrada,
          hora_salida: form.salida || undefined, observacion: form.observacion || 'Registrada a mano'
        })
        toast.success('Asistencia agregada')
      }
      onSaved()
    } catch (err: any) {
      setError(err.message || 'No se pudo guardar la asistencia')
    } finally {
      setSaving(false)
    }
  }

  const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`

  return (
    <div className="modal-overlay">
      <div className="modal-dialog" style={{ maxWidth: 500 }}>
        <div className="modal-header">
          <div>
            <h3>{editing ? 'Corregir asistencia' : 'Agregar asistencia'}</h3>
            <small style={{ color: '#64748b' }}>{workerName}</small>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X /></button>
        </div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Fecha *</label>
              <input type="date" max={todayLocal()} value={form.fecha} onChange={e => setForm(f => ({ ...f, fecha: e.target.value }))} required />
            </div>
            <div className="form-grid-2">
              <div className="form-group">
                <label>Hora de entrada *</label>
                <input type="time" value={form.entrada} onChange={e => setForm(f => ({ ...f, entrada: e.target.value }))} required />
              </div>
              <div className="form-group">
                <label>Hora de salida</label>
                <input type="time" value={form.salida} onChange={e => setForm(f => ({ ...f, salida: e.target.value }))} />
              </div>
            </div>
            <small style={{ color: '#64748b', marginTop: -8, display: 'flex', alignItems: 'center', gap: 6 }}>
              {minutes ? <>Total: <strong>{hm(minutes)} h</strong></> : 'Sin salida: queda como turno incompleto (no se paga hasta completarlo).'}
              {nextDay && <><Moon style={{ width: 12, height: 12 }} /> la salida es al día siguiente</>}
            </small>
            <div className="form-group">
              <label>Observación</label>
              <input value={form.observacion} onChange={e => setForm(f => ({ ...f, observacion: e.target.value }))} placeholder="Ej.: no marcó por corte de luz" />
            </div>
            {editing && (
              <div className="form-group">
                <label>Motivo del cambio *</label>
                <input value={form.motivo} autoFocus onChange={e => setForm(f => ({ ...f, motivo: e.target.value }))} placeholder="Ej.: olvidó marcar la salida" />
                <small className="form-hint" style={{ marginTop: 0 }}>Queda registrado con tu usuario en el historial de cambios.</small>
              </div>
            )}
            {error && <div className="ui-alert bad" role="alert">{error}</div>}
          </div>
          <div className="modal-footer">
            <button type="button" className="outline-btn" onClick={onClose} disabled={saving}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={saving}>{saving && <Loader2 className="spinner-icon" />} {editing ? 'Guardar corrección' : 'Agregar asistencia'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}
