'use client'

import React, { useEffect, useState } from 'react'
import { X, Loader2, Search } from 'lucide-react'
import { employeeService, type EmployeeData } from '@/services/employeeService'
import { attendanceService } from '@/services/attendanceService'
import { overtimeService } from '@/services/overtimeService'
import { extraWorkService } from '@/services/extraWorkService'
import { discountService } from '@/services/discountService'
import { calendarService } from '@/services/calendarService'
import { useToast } from '@/hooks/useToast'
import { CargoField } from './CargoField'
import { ScheduleEditor, defaultSchedule, fromSchedule, toScheduleInput, validateSchedule, type ScheduleDay } from './ScheduleEditor'
import { RateGroupsEditor, PRESET_SINGLE, toRateGroupInput, validateRateGroups, type RateGroupDraft } from './RateGroupsEditor'
import { todayIso } from '@/utils/dates'

interface ModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess?: () => void
  employees?: any[]
  catalogWorks?: any[]
}

// 1. MODAL NUEVO TRABAJADOR
export function NewEmployeeModal({ isOpen, onClose, onSuccess }: ModalProps) {
  const toast = useToast()
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState({
    dni: '',
    nombres: '',
    apellidos: '',
    telefono: '',
    direccion: '',
    correo: '',
    cargo: '',
    tipo_pago: 'SUELDO_FIJO',
    sueldo_inicial: '',
    frecuencia_pago: 'MENSUAL',
    fecha_ingreso: todayIso()
  })
  const [rateGroups, setRateGroups] = useState<RateGroupDraft[]>(PRESET_SINGLE())
  const [schedule, setSchedule] = useState<ScheduleDay[]>(defaultSchedule())
  const [searchingDni, setSearchingDni] = useState(false)

  // Esc cierra la pantalla (igual que la ✕).
  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const isHourly = form.tipo_pago === 'POR_HORAS'
  const dniComplete = /^\d{8}$/.test(form.dni)

  // Autocompleta nombres y apellidos (y la dirección si viene) desde RENIEC.
  const handleDniLookup = async () => {
    if (!dniComplete) {
      toast.warning('Escribe los 8 dígitos del DNI para buscar.')
      return
    }
    setSearchingDni(true)
    try {
      const result = await employeeService.lookupDni(form.dni)
      if (result.yaRegistrado) {
        const { nombre, estado } = result.yaRegistrado
        toast.warning(`Este DNI ya está registrado: ${nombre} (${estado}).${estado === 'Inactivo' ? ' Puedes reactivarlo desde la lista de trabajadores.' : ''}`)
        return
      }
      setForm(prev => ({
        ...prev,
        nombres: result.nombres || prev.nombres,
        apellidos: result.apellidos || prev.apellidos,
        direccion: prev.direccion || result.direccion
      }))
      toast.success('Datos completados desde RENIEC. Revísalos antes de registrar.')
    } catch (err: any) {
      toast.error(err.message || 'No fue posible consultar el DNI. Completa los datos a mano.')
    } finally {
      setSearchingDni(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.dni || !form.nombres || !form.apellidos || !form.cargo) {
      toast.error('Por favor complete los campos obligatorios: DNI, Nombres, Apellidos y Cargo.')
      return
    }
    if (!isHourly && !(Number(form.sueldo_inicial) > 0)) {
      toast.error('Indica el sueldo mensual del trabajador.')
      return
    }
    const rateProblem = isHourly ? validateRateGroups(rateGroups) : validateSchedule(schedule)
    if (rateProblem) {
      toast.error(rateProblem)
      return
    }

    setLoading(true)
    try {
      await employeeService.create({
        ...form,
        frecuencia_pago: isHourly ? form.frecuencia_pago : 'MENSUAL',
        ...(isHourly ? { grupos_tarifa: toRateGroupInput(rateGroups), sueldo_inicial: undefined } : { horario: toScheduleInput(schedule) })
      })
      toast.success('Trabajador registrado correctamente.')
      onSuccess?.()
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'No fue posible registrar al trabajador.')
    } finally {
      setLoading(false)
    }
  }

  // Pantalla completa, ordenada por secciones (no un formulario largo en una sola columna).
  return (
    <div className="fullscreen-form" role="dialog" aria-modal="true" aria-labelledby="new-employee-title">
      <form onSubmit={handleSubmit} className="fullscreen-form-inner">
        <header className="fullscreen-form-head">
          <div>
            <h2 id="new-employee-title">Nuevo trabajador</h2>
            <p>Completa sus datos. Los campos con * son obligatorios.</p>
          </div>
          <button type="button" className="fullscreen-form-close" onClick={onClose} aria-label="Cerrar" title="Cerrar sin guardar">
            <X />
          </button>
        </header>

        <div className="fullscreen-form-body">
          <div className="fullscreen-form-grid">
            {/* COLUMNA IZQUIERDA: quién es */}
            <div className="fullscreen-form-col">
              <section className="form-section">
                <h3><span>1</span> Identidad</h3>
                <div className="form-group">
                  <label>DNI *</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      required
                      inputMode="numeric"
                      maxLength={8}
                      placeholder="8 dígitos"
                      style={{ flex: 1, minWidth: 0 }}
                      value={form.dni}
                      onChange={e => setForm({ ...form, dni: e.target.value.replace(/\D/g, '').slice(0, 8) })}
                      onKeyDown={e => {
                        // Enter en el DNI busca en lugar de enviar el formulario.
                        if (e.key === 'Enter') { e.preventDefault(); handleDniLookup() }
                      }}
                    />
                    <button
                      type="button"
                      className="outline-btn"
                      onClick={handleDniLookup}
                      disabled={searchingDni || !dniComplete}
                      title="Completar nombres y apellidos con los datos de RENIEC"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
                    >
                      {searchingDni ? <Loader2 className="spinner-icon" size={16} /> : <Search size={16} />}
                      Buscar
                    </button>
                  </div>
                  <small className="form-hint">Con "Buscar" se completan nombres y apellidos desde RENIEC.</small>
                </div>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label>Nombres *</label>
                    <input required placeholder="Nombres" value={form.nombres} onChange={e => setForm({ ...form, nombres: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label>Apellidos *</label>
                    <input required placeholder="Apellidos" value={form.apellidos} onChange={e => setForm({ ...form, apellidos: e.target.value })} />
                  </div>
                </div>
              </section>

              <section className="form-section">
                <h3><span>2</span> Contacto</h3>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label>Teléfono</label>
                    <input placeholder="987 654 321" value={form.telefono} onChange={e => setForm({ ...form, telefono: e.target.value })} />
                  </div>
                  <div className="form-group">
                    <label>Correo</label>
                    <input type="email" placeholder="correo@ejemplo.com" value={form.correo} onChange={e => setForm({ ...form, correo: e.target.value })} />
                  </div>
                </div>
                <div className="form-group">
                  <label>Dirección</label>
                  <input placeholder="Dirección domiciliaria" value={form.direccion} onChange={e => setForm({ ...form, direccion: e.target.value })} />
                </div>
              </section>
            </div>

            {/* COLUMNA DERECHA: su trabajo y cómo se le paga */}
            <div className="fullscreen-form-col">
              <section className="form-section">
                <h3><span>3</span> Puesto y pago</h3>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label>Cargo *</label>
                    <CargoField value={form.cargo} onChange={cargo => setForm(f => ({ ...f, cargo }))} />
                  </div>
                  <div className="form-group">
                    <label>Fecha de ingreso *</label>
                    <input type="date" required value={form.fecha_ingreso} onChange={e => setForm({ ...form, fecha_ingreso: e.target.value })} />
                  </div>
                </div>
                <div className="form-grid-2">
                  <div className="form-group">
                    <label>Modalidad de remuneración</label>
                    <select
                      value={form.tipo_pago}
                      onChange={e => setForm({ ...form, tipo_pago: e.target.value, frecuencia_pago: e.target.value === 'SUELDO_FIJO' ? 'MENSUAL' : form.frecuencia_pago })}
                    >
                      <option value="SUELDO_FIJO">Sueldo fijo</option>
                      <option value="POR_HORAS">Pago por horas</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Frecuencia de pago</label>
                    <select
                      value={isHourly ? form.frecuencia_pago : 'MENSUAL'}
                      disabled={!isHourly}
                      onChange={e => setForm({ ...form, frecuencia_pago: e.target.value })}
                      title={isHourly ? undefined : 'El sueldo fijo se paga mensualmente'}
                    >
                      <option value="SEMANAL">Semanal (lunes a domingo)</option>
                      <option value="MENSUAL">Mensual</option>
                    </select>
                  </div>
                </div>
                {!isHourly && (
                  <div className="form-group" style={{ maxWidth: 260 }}>
                    <label>Sueldo mensual (S/) *</label>
                    <input type="number" step="0.01" min="0.01" required placeholder="0.00" value={form.sueldo_inicial} onChange={e => setForm({ ...form, sueldo_inicial: e.target.value })} />
                  </div>
                )}
              </section>

              {isHourly ? (
                <section className="form-section">
                  <h3><span>4</span> Tarifas por hora</h3>
                  <small className="form-hint">Cada día de la semana debe tener una tarifa.</small>
                  <RateGroupsEditor value={rateGroups} onChange={setRateGroups} disabled={loading} />
                </section>
              ) : (
                <section className="form-section">
                  <h3><span>4</span> Horario fijo</h3>
                  <small className="form-hint">Sirve para ver en el Tareo si debe tiempo o hizo de más. No cambia el sueldo.</small>
                  <ScheduleEditor value={schedule} onChange={setSchedule} disabled={loading} />
                </section>
              )}
            </div>
          </div>
        </div>

        <footer className="fullscreen-form-foot">
          <button type="button" className="outline-btn" onClick={onClose} disabled={loading}>Cancelar</button>
          <button type="submit" className="primary-btn" disabled={loading}>
            {loading && <Loader2 className="spinner-icon" />} Registrar trabajador
          </button>
        </footer>
      </form>
    </div>
  )
}


// 1b. MODAL EDITAR TRABAJADOR (datos personales; el sueldo y las tarifas tienen su propio flujo con historial)
interface EditEmployeeModalProps {
  employee: EmployeeData
  onClose: () => void
  onSuccess?: () => void
}

export function EditEmployeeModal({ employee, onClose, onSuccess }: EditEmployeeModalProps) {
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    dni: employee.dni || '',
    nombres: employee.nombres || '',
    apellidos: employee.apellidos || '',
    cargo: employee.role || '',
    telefono: employee.phone || '',
    correo: employee.email || '',
    direccion: employee.address || ''
  })

  // Horario fijo (solo sueldo fijo): se carga, y si cambia se guarda desde la fecha indicada.
  const isFixed = employee.paymentType === 'SUELDO_FIJO'
  const todayLocal = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
  const [schedule, setSchedule] = useState<ScheduleDay[] | null>(null)
  const [originalSchedule, setOriginalSchedule] = useState('')
  const [scheduleFrom, setScheduleFrom] = useState(todayLocal)
  useEffect(() => {
    if (!isFixed) return
    employeeService.getWorkSchedule(String(employee.id))
      .then(s => {
        const rows = s.dias.length ? fromSchedule(s.dias) : defaultSchedule().map(d => ({ ...d, trabaja: false }))
        setSchedule(rows)
        setOriginalSchedule(JSON.stringify(toScheduleInput(rows)))
      })
      .catch(() => setSchedule(defaultSchedule().map(d => ({ ...d, trabaja: false }))))
  }, [employee.id, isFixed])
  const scheduleChanged = schedule != null && JSON.stringify(toScheduleInput(schedule)) !== originalSchedule

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm(prev => ({ ...prev, [field]: e.target.value }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.dni || !form.nombres.trim() || !form.apellidos.trim() || !form.cargo.trim()) {
      toast.error('Por favor complete los campos obligatorios: DNI, Nombres, Apellidos y Cargo.')
      return
    }
    if (!/^\d{8}$/.test(form.dni)) {
      toast.error('El DNI debe tener 8 dígitos.')
      return
    }

    if (scheduleChanged && schedule) {
      const problem = validateSchedule(schedule)
      if (problem) { toast.error(problem); return }
      if (!scheduleFrom) { toast.error('Indica desde qué fecha aplica el nuevo horario.'); return }
    }

    setSaving(true)
    try {
      await employeeService.update(String(employee.id), form)
      if (scheduleChanged && schedule) {
        await employeeService.saveWorkSchedule(String(employee.id), { fecha_inicio: scheduleFrom, dias: toScheduleInput(schedule) })
      }
      toast.success('Datos del trabajador actualizados correctamente.')
      onSuccess?.()
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'No fue posible actualizar al trabajador.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal-dialog" style={{ maxWidth: 680 }}>
        <div className="modal-header">
          <h3>Editar trabajador</h3>
          <button className="modal-close" onClick={onClose}><X /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-row">
              <div className="form-group">
                <label>DNI *</label>
                <input
                  required
                  inputMode="numeric"
                  maxLength={8}
                  placeholder="8 dígitos"
                  value={form.dni}
                  onChange={e => setForm(prev => ({ ...prev, dni: e.target.value.replace(/\D/g, '').slice(0, 8) }))}
                />
              </div>
              <div className="form-group">
                <label>Cargo *</label>
                <CargoField value={form.cargo} onChange={cargo => setForm(f => ({ ...f, cargo }))} />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Nombres *</label>
                <input required placeholder="Nombres" value={form.nombres} onChange={set('nombres')} />
              </div>
              <div className="form-group">
                <label>Apellidos *</label>
                <input required placeholder="Apellidos" value={form.apellidos} onChange={set('apellidos')} />
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Teléfono</label>
                <input placeholder="987 654 321" value={form.telefono} onChange={set('telefono')} />
              </div>
              <div className="form-group">
                <label>Correo</label>
                <input type="email" placeholder="correo@ejemplo.com" value={form.correo} onChange={set('correo')} />
              </div>
            </div>
            <div className="form-group">
              <label>Dirección</label>
              <input placeholder="Dirección domiciliaria" value={form.direccion} onChange={set('direccion')} />
            </div>
            {isFixed && (
              <div className="form-group">
                <label>Horario fijo</label>
                <small style={{ color: '#64748b', marginTop: -2 }}>Sirve para ver en el Tareo si debe tiempo o hizo de más. No cambia el sueldo.</small>
                {schedule ? <ScheduleEditor value={schedule} onChange={setSchedule} disabled={saving} /> : <small style={{ color: '#94a3b8' }}>Cargando horario…</small>}
                {scheduleChanged && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12, color: '#475569' }}>El nuevo horario aplica desde</span>
                    <input type="date" value={scheduleFrom} onChange={e => setScheduleFrom(e.target.value)} style={{ width: 160 }} />
                    <span style={{ fontSize: 11.5, color: '#94a3b8' }}>(los días anteriores mantienen el horario de antes)</span>
                  </div>
                )}
              </div>
            )}
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
              El sueldo, las tarifas por hora y la frecuencia de pago se cambian desde el perfil del
              trabajador, para conservar su historial.
            </p>
          </div>
          <div className="modal-footer">
            <button type="button" className="outline-btn" onClick={onClose} disabled={saving}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={saving}>
              {saving && <Loader2 className="spinner-icon" />} Guardar cambios
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// 2. MODAL REGISTRAR ASISTENCIA
export function AttendanceModal({ isOpen, onClose, onSuccess, employees = [] }: ModalProps) {
  const toast = useToast()
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState({
    trabajador_id: employees[0]?.id || '1',
    fecha: todayIso(),
    hora_entrada: '08:00',
    hora_salida: '16:00',
    observacion: ''
  })

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      await attendanceService.register({
        trabajador_id: form.trabajador_id || employees[0]?.id || '1',
        fecha: form.fecha,
        hora_entrada: form.hora_entrada,
        hora_salida: form.hora_salida,
        observacion: form.observacion
      })
      toast.success('Asistencia registrada y horas calculadas correctamente.')
      onSuccess?.()
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'No fue posible registrar la asistencia.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal-dialog">
        <div className="modal-header">
          <h3>Registrar asistencia</h3>
          <button className="modal-close" onClick={onClose}><X /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Trabajador *</label>
              <select value={form.trabajador_id} onChange={e => setForm({ ...form, trabajador_id: e.target.value })}>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>{emp.name || `${emp.nombres} ${emp.apellidos}`} ({emp.dni})</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Fecha *</label>
              <input type="date" required value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} />
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Hora entrada *</label>
                <input type="time" required value={form.hora_entrada} onChange={e => setForm({ ...form, hora_entrada: e.target.value })} />
              </div>
              <div className="form-group">
                <label>Hora salida</label>
                <input type="time" value={form.hora_salida} onChange={e => setForm({ ...form, hora_salida: e.target.value })} />
              </div>
            </div>
            <div className="form-group">
              <label>Observación</label>
              <input placeholder="Ej. Salida regular autorizada" value={form.observacion} onChange={e => setForm({ ...form, observacion: e.target.value })} />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="outline-btn" onClick={onClose} disabled={loading}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={loading}>
              {loading && <Loader2 className="spinner-icon" />} Guardar asistencia
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// 3. MODAL REGISTRAR HORA EXTRA
export function OvertimeModal({ isOpen, onClose, onSuccess, employees = [] }: ModalProps) {
  const toast = useToast()
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState({
    trabajador_id: employees[0]?.id || '1',
    fecha: todayIso(),
    minutos: 60,
    observacion: ''
  })

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      await overtimeService.register({
        trabajador_id: form.trabajador_id || employees[0]?.id || '1',
        fecha: form.fecha,
        minutos: Number(form.minutos),
        observacion: form.observacion
      })
      toast.success('Hora extra registrada. Monto calculado por el backend.')
      onSuccess?.()
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'No fue posible registrar la hora extra.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal-dialog">
        <div className="modal-header">
          <h3>Registrar hora extra</h3>
          <button className="modal-close" onClick={onClose}><X /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Trabajador *</label>
              <select value={form.trabajador_id} onChange={e => setForm({ ...form, trabajador_id: e.target.value })}>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>{emp.name || `${emp.nombres} ${emp.apellidos}`} ({emp.dni})</option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Fecha *</label>
                <input type="date" required value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} />
              </div>
              <div className="form-group">
                <label>Minutos trabajados *</label>
                <input type="number" required min="15" step="15" value={form.minutos} onChange={e => setForm({ ...form, minutos: Number(e.target.value) })} />
              </div>
            </div>
            <div className="form-group">
              <label>Motivo / Observación</label>
              <input placeholder="Ej. Apoyo extraordinario en mantenimiento" value={form.observacion} onChange={e => setForm({ ...form, observacion: e.target.value })} />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="outline-btn" onClick={onClose} disabled={loading}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={loading}>
              {loading && <Loader2 className="spinner-icon" />} Registrar hora extra
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// 4. MODAL TRABAJO EXTRA
export function ExtraWorkModal({ isOpen, onClose, onSuccess, employees = [], catalogWorks = [] }: ModalProps) {
  const toast = useToast()
  const [loading, setLoading] = useState(false)
  const defaultCatalog = catalogWorks.length > 0 ? catalogWorks : [
    { id: 1, nombre: 'Limpieza de piscina', precio_actual: 95 },
    { id: 2, nombre: 'Limpieza de duchas', precio_actual: 105 },
    { id: 3, nombre: 'Preparación y apertura de local', precio_actual: 70 }
  ]
  const [form, setForm] = useState({
    trabajador_id: employees[0]?.id || '1',
    trabajo_id: defaultCatalog[0]?.id || 1,
    fecha: todayIso(),
    observacion: ''
  })

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      await extraWorkService.register({
        trabajador_id: form.trabajador_id || employees[0]?.id || '1',
        trabajo_id: form.trabajo_id || defaultCatalog[0]?.id || 1,
        fecha: form.fecha,
        observacion: form.observacion
      })
      toast.success('Trabajo extra individual registrado correctamente.')
      onSuccess?.()
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'No fue posible registrar el trabajo extra.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal-dialog">
        <div className="modal-header">
          <h3>Registrar trabajo extra</h3>
          <button className="modal-close" onClick={onClose}><X /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Trabajador *</label>
              <select value={form.trabajador_id} onChange={e => setForm({ ...form, trabajador_id: e.target.value })}>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>{emp.name || `${emp.nombres} ${emp.apellidos}`} ({emp.dni})</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Servicio del catálogo *</label>
              <select value={form.trabajo_id} onChange={e => setForm({ ...form, trabajo_id: Number(e.target.value) })}>
                {defaultCatalog.map((c: any) => (
                  <option key={c.id} value={c.id}>{c.nombre || c.work} (S/ {Number(c.precio_actual || c.price || 95).toFixed(2)})</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>Fecha *</label>
              <input type="date" required value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Observación</label>
              <input placeholder="Ej. Realizado al cierre de turno" value={form.observacion} onChange={e => setForm({ ...form, observacion: e.target.value })} />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="outline-btn" onClick={onClose} disabled={loading}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={loading}>
              {loading && <Loader2 className="spinner-icon" />} Registrar trabajo
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// 5. MODAL REGISTRAR DESCUENTO
export function DiscountModal({ isOpen, onClose, onSuccess, employees = [] }: ModalProps) {
  const toast = useToast()
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState({
    trabajador_id: employees[0]?.id || '1',
    concepto: 'Consumo en cafetería',
    monto: '15.00',
    fecha: todayIso(),
    observacion: ''
  })

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      await discountService.register({
        trabajador_id: form.trabajador_id || employees[0]?.id || '1',
        concepto: form.concepto,
        monto: Number(form.monto),
        fecha: form.fecha,
        observacion: form.observacion
      })
      toast.success('Descuento registrado correctamente.')
      onSuccess?.()
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'No fue posible registrar el descuento.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal-dialog">
        <div className="modal-header">
          <h3>Registrar descuento</h3>
          <button className="modal-close" onClick={onClose}><X /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Trabajador *</label>
              <select value={form.trabajador_id} onChange={e => setForm({ ...form, trabajador_id: e.target.value })}>
                {employees.map(emp => (
                  <option key={emp.id} value={emp.id}>{emp.name || `${emp.nombres} ${emp.apellidos}`} ({emp.dni})</option>
                ))}
              </select>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Concepto *</label>
                <input required placeholder="Ej. Adelanto, Consumo" value={form.concepto} onChange={e => setForm({ ...form, concepto: e.target.value })} />
              </div>
              <div className="form-group">
                <label>Monto (S/) *</label>
                <input required type="number" step="0.01" value={form.monto} onChange={e => setForm({ ...form, monto: e.target.value })} />
              </div>
            </div>
            <div className="form-group">
              <label>Fecha *</label>
              <input type="date" required value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} />
            </div>
            <div className="form-group">
              <label>Detalle / Observación</label>
              <input placeholder="Ej. Solicitud firmada de adelanto" value={form.observacion} onChange={e => setForm({ ...form, observacion: e.target.value })} />
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="outline-btn" onClick={onClose} disabled={loading}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={loading}>
              {loading && <Loader2 className="spinner-icon" />} Registrar descuento
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// 6. MODAL CALCULAR PLANILLA (BACKEND)
// 7. MODAL EVENTO EN CALENDARIO
export function CalendarModal({ isOpen, onClose, onSuccess }: ModalProps) {
  const toast = useToast()
  const [loading, setLoading] = useState(false)
  const [form, setForm] = useState({
    nombre: '',
    fecha_inicio: todayIso(),
    fecha_fin: todayIso(),
    tipo: 'FERIADO'
  })

  if (!isOpen) return null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      await calendarService.create(form)
      toast.success('Fecha especial guardada en el calendario.')
      onSuccess?.()
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'No fue posible registrar la fecha en calendario.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal-dialog">
        <div className="modal-header">
          <h3>Registrar evento en calendario</h3>
          <button className="modal-close" onClick={onClose}><X /></button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Nombre del evento *</label>
              <input required placeholder="Ej. Feriado local o Campaña Especial" value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} />
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>Fecha inicio *</label>
                <input type="date" required value={form.fecha_inicio} onChange={e => setForm({ ...form, fecha_inicio: e.target.value })} />
              </div>
              <div className="form-group">
                <label>Fecha fin *</label>
                <input type="date" required value={form.fecha_fin} onChange={e => setForm({ ...form, fecha_fin: e.target.value })} />
              </div>
            </div>
            <div className="form-group">
              <label>Tipo de evento</label>
              <select value={form.tipo} onChange={e => setForm({ ...form, tipo: e.target.value })}>
                <option value="FERIADO">Feriado</option>
                <option value="CAMPANA">Campaña especial</option>
                <option value="FECHA_ESPECIAL">Fecha especial</option>
              </select>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="outline-btn" onClick={onClose} disabled={loading}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={loading}>
              {loading && <Loader2 className="spinner-icon" />} Guardar fecha
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
