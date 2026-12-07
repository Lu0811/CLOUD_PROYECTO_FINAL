'use client'

import { FogMonitoringView } from '@/components/FogMonitoringView'

import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react'
import {
  Bell, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock3, CreditCard,
  Download, FileBarChart, Gauge, LayoutDashboard, LogOut, Menu, MoreHorizontal, Plus,
  Search, Settings, ShieldCheck, Sparkles, TrendingUp, UserRound, Users, WalletCards, X, RefreshCw, ClipboardList, Banknote, Gift,
  AlertTriangle, Check, CheckCircle2, Edit2, Building2
} from 'lucide-react'

// Servicios conectados a la API REST del Backend
import { authService, User } from '@/services/authService'
import { UNAUTHORIZED_EVENT } from '@/services/api'
import { employeeService, EmployeeData } from '@/services/employeeService'
import { attendanceService, AttendanceRecord } from '@/services/attendanceService'
import { overtimeService, OvertimeItem } from '@/services/overtimeService'
import { extraWorkService, ExtraWorkItem } from '@/services/extraWorkService'
import { discountService, DiscountItem } from '@/services/discountService'
import { paymentService, PaymentItem } from '@/services/paymentService'
import { gratificationService } from '@/services/gratificationService'
import { calendarService, CalendarEvent } from '@/services/calendarService'
import { timeControlService, TimeMovement } from '@/services/timeControlService'
import { scheduleService } from '@/services/scheduleService'
import { reportService } from '@/services/reportService'
import { dashboardService, DashboardData } from '@/services/dashboardService'

// Componentes de Feedback y Toasts
import { ToastProvider, useToast } from '@/components/Toast'
import { LoadingState, EmptyState, ErrorState } from '@/components/FeedbackStates'
import {
  NewEmployeeModal, AttendanceModal, OvertimeModal, ExtraWorkModal,
  DiscountModal, CalendarModal
} from '@/components/ActionModals'
import { SystemConfigView } from '@/components/SystemConfigView'
import { getAvatarUrl } from '@/lib/avatars'
import { LoginPage } from '@/components/LoginPage'
import { UsersView } from '@/components/UsersView'
import { CompanyView } from '@/components/CompanyView'
import { companyService } from '@/services/companyService'
import { ClockShortcut } from '@/components/ClockShortcut'
import type { FormPrefill } from '@/utils/formPrefill'
import { BiometricPanel } from '@/components/BiometricPanel'
import { ClockDevices } from '@/components/ClockDevices'
import { ChangePasswordGate } from '@/components/ChangePasswordGate'
import { TimesheetTable } from '@/components/TimesheetTable'
import { WorkerSelectPrompt } from '@/components/UnifiedViewHeader'
import { GratificationTable } from '@/components/GratificationTable'
import { AttendanceView } from '@/components/AttendanceView'
import { ExtraWorksView } from '@/components/ExtraWorksView'
import { DiscountsView } from '@/components/DiscountsView'
import { PayrollSummaryView } from '@/components/PayrollSummaryView'
import { PayFrequencyPanel, RateSchedulePanel } from '@/components/WorkerPayConfig'
import { describeHourlyRate, describeSalary } from '@/services/payrollService'
import { EmployeesManagementView } from '@/components/EmployeesManagementView'

type Section = { label: string; icon: any; key: string; /** Solo lo ve el administrador. */ adminOnly?: boolean }

// Menú agrupado en el orden en que se trabaja: registros → adicionales → pagos.
const sidebarGroups: { title: string; items: Section[] }[] = [
  {
    title: 'REGISTROS',
    items: [
      { label: 'Asistencia', icon: CalendarDays, key: 'asistencia' },
      { label: 'Tareo Personal', icon: ClipboardList, key: 'pagos' }
    ]
  },
  {
    title: 'ADICIONALES',
    items: [
      { label: 'Trabajos Extras', icon: Sparkles, key: 'trabajos-extras' },
      { label: 'Descuentos', icon: AlertTriangle, key: 'descuentos' }
    ]
  },
  {
    title: 'PAGOS',
    items: [
      { label: 'Liquidación de Pago', icon: Banknote, key: 'resumen-pago' },
      { label: 'Liquidación de Gratificación', icon: Gift, key: 'gratificaciones' }
    ]
  },
  {
    title: 'ADMINISTRACIÓN',
    items: [
      { label: 'Trabajadores', icon: Users, key: 'trabajadores' },
      { label: 'Monitoreo Fog', icon: Gauge, key: 'fog', adminOnly: true },
      { label: 'Usuarios', icon: ShieldCheck, key: 'usuarios', adminOnly: true },
      { label: 'Datos de la empresa', icon: Building2, key: 'empresa', adminOnly: true },
      { label: 'Configuración', icon: Settings, key: 'configuracion' }
    ]
  }
]

const titles: Record<string, string> = {
  pagos: 'Tareo Personal',
  asistencia: 'Asistencia',
  gratificaciones: 'Liquidación de Gratificación',
  'trabajos-extras': 'Trabajos Extras',
  descuentos: 'Descuentos y Adelantos',
  'resumen-pago': 'Liquidación de Pago',
  trabajadores: 'Maestro de Trabajadores',
  configuracion: 'Configuración General',
  fog: 'Monitoreo Fog',
  usuarios: 'Usuarios',
  empresa: 'Datos de la empresa'
}

function Badge({ children, tone = 'blue' }: { children: React.ReactNode; tone?: string }) {
  return <span className={`badge badge-${tone}`}>{children}</span>
}
function Card({ children, className = '', style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties }) {
  return <section className={`card ${className}`} style={style}>{children}</section>
}
function PageHeader({ title, description, action }: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <div className="breadcrumb">Inicio <span>/</span> {title}</div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  )
}
function MiniChart({ values, color = '#60c8e9' }: { values: number[]; color?: string }) {
  const max = Math.max(...values, 1)
  return (
    <div className="mini-chart" aria-label="Gráfico de tendencia">
      {values.map((v, i) => (
        <div className="bar-wrap" key={i}>
          <div className="bar" style={{ height: `${(v / max) * 100}%`, background: color }} />
        </div>
      ))}
    </div>
  )
}
function Stat({ icon: Icon, label, value, note, tone = 'blue' }: { icon: any; label: string; value: string; note: string; tone?: string }) {
  return (
    <Card className="stat">
      <div className={`stat-icon ${tone}`}><Icon /></div>
      <div>
        <div className="eyebrow">{label}</div>
        <strong>{value}</strong>
        <small>{note}</small>
      </div>
    </Card>
  )
}
function Table({ headers, rows, renderRow }: { headers: string[]; rows: any[]; renderRow?: (row: any, i: number) => React.ReactNode }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{headers.map(h => <th key={h}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => renderRow ? renderRow(r, i) : (
            <tr key={i}>
              {Array.isArray(r) ? r.map((c, j) => <td key={j}>{c}</td>) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---------------- DASHBOARD ----------------
function Dashboard({ navigate }: { navigate: (s: string) => void }) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const res = await dashboardService.getDashboardData()
      setData(res)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  if (loading || !data) {
    return <LoadingState message="Cargando resumen del Dashboard..." />
  }

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Resumen general y estado operativo de Recursos Humanos"
        action={
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="outline-btn" onClick={loadData}>
              <RefreshCw style={{ width: 14 }} /> Actualizar
            </button>
            <button className="primary-btn" onClick={() => navigate('reportes')}>
              <Download /> Descargar reporte
            </button>
          </div>
        }
      />

      {/* Métricas clave */}
      <div className="stats-grid">
        <Stat icon={Users} label="Trabajadores activos" value={data.stats.activeWorkers} note="+2 este mes" tone="navy" />
        <Stat icon={Clock3} label="Horas trabajadas" value={data.stats.hoursWorked} note="+8.4% vs. mes anterior" />
        <Stat icon={WalletCards} label="Pagos estimados" value={data.stats.estimatedPayments} note="Periodo enero 2026" tone="mint" />
        <Stat icon={Gauge} label="Horas extras pendientes" value={data.stats.pendingOvertime} note={data.stats.pendingOvertimeCount} tone="yellow" />
      </div>

      {/* Accesos rápidos limpios */}
      <div className="dashboard-actions-bar">
        <div className="action-card-btn" onClick={() => navigate('trabajadores')} role="button" tabIndex={0}>
          <div className="btn-icon navy"><Users /></div>
          <div>
            <strong>Trabajadores</strong>
            <span>Ver equipo y expedientes</span>
          </div>
        </div>
        <div className="action-card-btn" onClick={() => navigate('asistencia')} role="button" tabIndex={0}>
          <div className="btn-icon"><CalendarDays /></div>
          <div>
            <strong>Asistencia</strong>
            <span>Entradas, salidas y horas</span>
          </div>
        </div>
        <div className="action-card-btn" onClick={() => navigate('horas-extras')} role="button" tabIndex={0}>
          <div className="btn-icon yellow"><TrendingUp /></div>
          <div>
            <strong>Horas extras</strong>
            <span>Revisar y aprobar</span>
          </div>
        </div>
        <div className="action-card-btn" onClick={() => navigate('pagos')} role="button" tabIndex={0}>
          <div className="btn-icon mint"><WalletCards /></div>
          <div>
            <strong>Planilla y Pagos</strong>
            <span>Liquidación mensual</span>
          </div>
        </div>
      </div>

      {/* Panel principal: Gráfico mensual + Actividad reciente */}
      <div className="content-grid">
        <Card className="chart-card">
          <div className="card-heading">
            <div>
              <h2>Horas trabajadas del personal</h2>
              <p>Evolución mensual consolidada del equipo</p>
            </div>
            <select><option>Año 2026</option></select>
          </div>
          <div className="chart-big">
            <div className="y-axis"><span>200h</span><span>150h</span><span>100h</span><span>50h</span><span>0h</span></div>
            <div className="chart-area">
              <div className="grid-lines" />
              <MiniChart values={data.chartData.hours} />
              <div className="x-axis">
                {['Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic', 'Ene'].map(x => <span key={x}>{x}</span>)}
              </div>
            </div>
          </div>
        </Card>

        <Card className="activity">
          <div className="card-heading">
            <div>
              <h2>Actividad reciente</h2>
              <p>Últimos movimientos del personal</p>
            </div>
            <button className="icon-btn" onClick={loadData} title="Actualizar"><RefreshCw style={{ width: 14 }} /></button>
          </div>
          {data.activities.map(([title, detail, time, icon], i) => (
            <div className="activity-row" key={i}>
              <div className={`activity-icon ${icon}`}><Sparkles /></div>
              <div>
                <strong>{title}</strong>
                <p>{detail}</p>
              </div>
              <time>{time}</time>
            </div>
          ))}
          <button className="text-btn" onClick={() => navigate('asistencia')}>
            Ver registro completo de asistencia <ChevronRight />
          </button>
        </Card>
      </div>
    </>
  )
}


// ---------------- EMPLOYEES ----------------
function Employees({ navigate, onSelectWorker }: { navigate: (s: string) => void; onSelectWorker: (id: string) => void }) {
  const [employees, setEmployees] = useState<EmployeeData[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('Todos los cargos')
  const [statusFilter, setStatusFilter] = useState('Todos los estados')
  const [modalOpen, setModalOpen] = useState(false)

  const fetchEmployees = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await employeeService.getAll({ search: query, status: statusFilter })
      setEmployees(data)
    } catch (err: any) {
      setError(err.message || 'No fue posible cargar los trabajadores.')
    } finally {
      setLoading(false)
    }
  }, [query, statusFilter])

  useEffect(() => {
    fetchEmployees()
  }, [fetchEmployees])

  const filtered = useMemo(() => {
    return employees.filter(e => {
      const matchesSearch = `${e.name} ${e.dni} ${e.role}`.toLowerCase().includes(query.toLowerCase())
      const matchesRole = roleFilter === 'Todos los cargos' || e.role === roleFilter
      const matchesStatus = statusFilter === 'Todos los estados' || e.status === statusFilter
      return matchesSearch && matchesRole && matchesStatus
    })
  }, [employees, query, roleFilter, statusFilter])

  const roles = useMemo(() => {
    const list = Array.from(new Set(employees.map(e => e.role).filter(Boolean)))
    return ['Todos los cargos', ...list]
  }, [employees])

  return (
    <>
      <PageHeader
        title="Trabajadores"
        description="Gestiona la información y condiciones laborales de tu equipo"
        action={
          <button className="primary-btn" onClick={() => setModalOpen(true)}>
            <Plus /> Nuevo trabajador
          </button>
        }
      />
      <Card>
        <div className="toolbar">
          <div className="search">
            <Search />
            <input
              placeholder="Buscar por nombre o DNI..."
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>
          <select value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
            {roles.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="Todos los estados">Todos los estados</option>
            <option value="Activo">Activo</option>
            <option value="Inactivo">Inactivo</option>
          </select>
          <button className="outline-btn" onClick={fetchEmployees}>
            <RefreshCw style={{ width: 14 }} /> Actualizar
          </button>
        </div>

        {loading ? (
          <LoadingState message="Cargando trabajadores..." />
        ) : error ? (
          <ErrorState message={error} onRetry={fetchEmployees} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No se encontraron trabajadores"
            description="Intenta cambiar los términos de búsqueda o registra un nuevo trabajador."
            action={<button className="primary-btn" onClick={() => setModalOpen(true)}><Plus /> Nuevo trabajador</button>}
          />
        ) : (
          <Table
            headers={['DNI', 'Nombre completo', 'Teléfono', 'Cargo', 'Modalidad de pago', 'Estado', 'Acciones']}
            rows={filtered}
            renderRow={(r: EmployeeData) => (
              <tr
                key={r.id}
                onClick={() => {
                  onSelectWorker(r.id)
                  navigate('perfil')
                }}
                className="clickable"
              >
                <td className="muted">{r.dni}</td>
                <td>
                  <div className="person">
                    <span className="avatar">{r.initials}</span>
                    <strong>{r.name}</strong>
                  </div>
                </td>
                <td>{r.phone || '—'}</td>
                <td>{r.role}</td>
                <td>{r.modality}</td>
                <td>
                  <Badge tone={r.status === 'Activo' ? 'green' : 'red'}>{r.status}</Badge>
                </td>
                <td>
                  <button
                    className="icon-btn"
                    onClick={(e) => {
                      e.stopPropagation()
                      onSelectWorker(r.id)
                      navigate('perfil')
                    }}
                    title="Ver perfil completo"
                  >
                    <MoreHorizontal />
                  </button>
                </td>
              </tr>
            )}
          />
        )}
      </Card>
      {!loading && !error && (
        <div className="table-footer">
          <span>Mostrando {filtered.length} de {employees.length} trabajadores</span>
          <div className="pagination">
            <button><ChevronLeft /></button>
            <button className="active">1</button>
            <button><ChevronRight /></button>
          </div>
        </div>
      )}

      <NewEmployeeModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSuccess={fetchEmployees}
      />
    </>
  )
}

// Helper para formatear fecha de asistencia en día de semana y dd/mm/aaaa
function formatAttendanceDate(dateStr: string) {
  if (!dateStr) return { dayName: '—', formattedDate: '—' }
  try {
    const parts = dateStr.split('-')
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10)
      const month = parseInt(parts[1], 10) - 1
      const day = parseInt(parts[2], 10)
      const d = new Date(year, month, day)
      const dayName = d.toLocaleDateString('es-PE', { weekday: 'long' })
      const capitalizedDay = dayName.charAt(0).toUpperCase() + dayName.slice(1)
      const formattedDate = `${String(day).padStart(2, '0')}/${String(month + 1).padStart(2, '0')}/${year}`
      return { dayName: capitalizedDay, formattedDate }
    }
  } catch {}
  return { dayName: '—', formattedDate: dateStr }
}

// ---------------- PROFILE ----------------
function Profile({ workerId, navigate }: { workerId: string; navigate: (s: string) => void }) {
  const [activeModule, setActiveModule] = useState<string | null>(null)
  const [activeModal, setActiveModal] = useState<string | null>(null)
  const [worker, setWorker] = useState<EmployeeData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editingPersonal, setEditingPersonal] = useState(false)
  const [personalForm, setPersonalForm] = useState({ phone: '', email: '', address: '' })
  const toast = useToast()

  // Estados para edición de Sueldo Fijo y Horario
  const [editingSalary, setEditingSalary] = useState(false)
  const [salaryInput, setSalaryInput] = useState<number | string>('')
  const [scheduleInput, setScheduleInput] = useState({
    entrada: '06:30',
    salida: '14:30',
    dias: 'Lunes a Viernes'
  })

  // Modal de confirmación obligatoria previa a guardar
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean
    title: string
    description: string
    actionType: 'salary'
  } | null>(null)
  const [isUpdating, setIsUpdating] = useState(false)

  const fetchProfile = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await employeeService.getById(workerId || '1')
      setWorker(data)
      setPersonalForm({
        phone: data.phone || '',
        email: data.email || '',
        address: data.address || ''
      })
      setSalaryInput(data.salary ?? '')
      if (data.schedules && data.schedules.length > 0) {
        setScheduleInput({
          entrada: data.schedules[0].hora_entrada_esperada?.slice(0, 5) || '06:30',
          salida: data.schedules[0].hora_salida_esperada?.slice(0, 5) || '14:30',
          dias: 'Lunes a Viernes'
        })
      }
    } catch (err: any) {
      setError(err.message || 'No fue posible cargar el perfil del trabajador.')
    } finally {
      setLoading(false)
    }
  }, [workerId])

  useEffect(() => {
    fetchProfile()
  }, [fetchProfile])

  if (loading) {
    return <LoadingState message="Cargando perfil del trabajador..." />
  }

  if (error || !worker) {
    return <ErrorState message={error || 'Trabajador no encontrado'} onRetry={fetchProfile} />
  }

  const handleSavePersonal = async () => {
    try {
      await employeeService.update(worker.id, {
        telefono: personalForm.phone,
        correo: personalForm.email,
        direccion: personalForm.address
      })
      toast.success('Datos personales actualizados correctamente.')
      setEditingPersonal(false)
      fetchProfile()
    } catch (err: any) {
      toast.error(err.message || 'Error al actualizar datos personales.')
    }
  }

  const handleModuleAction = (key: string) => {
    if (key === 'asistencia') setActiveModal('asistencia')
    else if (key === 'horas-extras') setActiveModal('overtime')
    else if (key === 'trabajos-extras') setActiveModal('extraWork')
    else if (key === 'descuentos') setActiveModal('discount')
    else if (key === 'pagos') navigate('resumen-pago')
    else toast.info(`Sección ${key} sincronizada con la base de datos.`)
  }

  // Solicitud de cambio de sueldo y horario con confirmación previa
  const requestSalaryUpdate = () => {
    const num = Number(salaryInput)
    if (!num || num <= 0) {
      toast.error('Por favor ingrese un sueldo mensual válido.')
      return
    }
    setConfirmDialog({
      isOpen: true,
      title: 'Confirmar Actualización de Sueldo y Horario',
      description: `¿Está seguro de actualizar el sueldo fijo de ${worker.name} a S/. ${num.toFixed(2)} y su horario habitual a ${scheduleInput.entrada} - ${scheduleInput.salida} (${scheduleInput.dias})? Esta acción se registrará formalmente con fecha y usuario.`,
      actionType: 'salary'
    })
  }

  // Ejecución de la acción una vez confirmada
  const executeConfirmedAction = async () => {
    if (!confirmDialog || !worker) return
    setIsUpdating(true)
    try {
      if (confirmDialog.actionType === 'salary') {
        await employeeService.updateSalary(worker.id, {
          sueldo: Number(salaryInput),
          motivo: 'Ajuste contractual y horario de trabajo'
        })
        await scheduleService.save({
          trabajador_id: worker.id,
          dia_semana: 'LUNES',
          hora_entrada_esperada: scheduleInput.entrada,
          hora_salida_esperada: scheduleInput.salida
        })
        toast.success(`Sueldo fijo y horario actualizados exitosamente a S/. ${Number(salaryInput).toFixed(2)}`)
        setEditingSalary(false)
      }
      setConfirmDialog(null)
      fetchProfile()
    } catch (err: any) {
      toast.error(err.message || 'Error al procesar la actualización.')
    } finally {
      setIsUpdating(false)
    }
  }

  // Cómputo de asistencias y horas para resumen de conteo
  const totalAsistencias = (worker.recentAttendance || []).length
  const totalMinutosAsistencia = (worker.recentAttendance || []).reduce((acc: number, curr: any) => acc + (curr.minutos_trabajados || 0), 0)
  const totalHorasStr = `${Math.floor(totalMinutosAsistencia / 60)}h ${(totalMinutosAsistencia % 60).toString().padStart(2, '0')}m`
  const completasCount = (worker.recentAttendance || []).filter((a: any) => a.estado === 'Completa' || a.estado === 'Normal' || a.estado === 'Activo').length

  // LOS 4 MÓDULOS ESENCIALES Y COHERENTES DEL TRABAJADOR
  const workerModules = [
    {
      key: 'asistencia',
      title: 'Asistencia',
      subtitle: 'Historial de entradas, salidas y conteo de días',
      icon: CalendarDays,
      tone: 'navy',
      badge: `${totalAsistencias} asistencias`
    },
    {
      key: 'tarifas',
      title: 'Tarifas y Sueldo',
      subtitle: worker.paymentType === 'SUELDO_FIJO' ? 'Sueldo fijo mensual con horario' : 'Pago por horas trabajadas',
      icon: WalletCards,
      tone: 'mint',
      badge: worker.paymentType === 'SUELDO_FIJO' ? describeSalary(worker.salary) : describeHourlyRate(worker)
    },
    {
      key: 'pagos',
      title: 'Tareo Personal',
      subtitle: 'Horas y cálculo por semanas para revisar antes de pagar',
      icon: CreditCard,
      tone: 'navy',
      badge: 'Cómputo mensual'
    },
    {
      key: 'gratificaciones',
      title: 'Liquidación de Gratificación',
      subtitle: 'Planilla semestral y recibo de recepción',
      icon: FileBarChart,
      tone: 'sky',
      badge: 'Enero a Junio 2026'
    }
  ]

  const secondaryModules = [
    {
      key: 'horas-extras',
      title: 'Horas y Trabajos Extras',
      subtitle: 'Servicios de catálogo y horas adicionales',
      icon: Sparkles,
      tone: 'sky',
      badge: `${(worker.overtimeList?.length || 0) + (worker.extraWorksList?.length || 0)} registros`
    },
    {
      key: 'descuentos',
      title: 'Descuentos',
      subtitle: 'Deducciones por tardanzas o adelantos',
      icon: X,
      tone: 'red',
      badge: `${worker.discountsList?.length || 0} aplicados`
    }
  ]

  // Contenido de la subsección seleccionada
  const renderSelectedModule = (key: string) => {
    // 1. ASISTENCIA: Solo historial de hora de entrada, salida, día y conteo
    if (key === 'asistencia') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Tarjetas de conteo de asistencia */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
            <Card style={{ padding: '1.2rem', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10 }}>
              <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', color: '#64748b', fontWeight: 600 }}>Total Días Asistidos</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#102f50', marginTop: 4 }}>
                {totalAsistencias} <span style={{ fontSize: '0.9rem', fontWeight: 500, color: '#64748b' }}>jornadas</span>
              </div>
            </Card>
            <Card style={{ padding: '1.2rem', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10 }}>
              <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', color: '#64748b', fontWeight: 600 }}>Total Horas Registradas</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#0284c7', marginTop: 4 }}>
                {totalHorasStr}
              </div>
            </Card>
            <Card style={{ padding: '1.2rem', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 10 }}>
              <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', color: '#64748b', fontWeight: 600 }}>Asistencias Completas</span>
              <div style={{ fontSize: '1.5rem', fontWeight: 800, color: '#16a34a', marginTop: 4 }}>
                {completasCount} <span style={{ fontSize: '0.9rem', fontWeight: 500, color: '#64748b' }}>completadas</span>
              </div>
            </Card>
          </div>

          <Card className="tab-panel">
            <div className="card-heading">
              <div>
                <h2>Historial de Asistencia</h2>
                <p>Hora de entrada, hora de salida, día y cómputo de horas laboradas · {worker.name}</p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="primary-btn" onClick={() => handleModuleAction('asistencia')}>
                  <Plus /> Registrar marca
                </button>
              </div>
            </div>

            <Table
              headers={['Día de la semana', 'Fecha', 'Hora de entrada', 'Hora de salida', 'Total horas día', 'Estado']}
              rows={(worker.recentAttendance || []).map((a: any) => {
                const { dayName, formattedDate } = formatAttendanceDate(a.fecha)
                const mins = a.minutos_trabajados || 0
                const horasDia = `${Math.floor(mins / 60)}h ${(mins % 60).toString().padStart(2, '0')}m`
                return [
                  dayName,
                  formattedDate,
                  a.hora_entrada ? a.hora_entrada.slice(0, 5) : '—',
                  a.hora_salida ? a.hora_salida.slice(0, 5) : '—',
                  horasDia,
                  a.estado || 'Completa'
                ]
              })}
              renderRow={(r, i) => (
                <tr key={i}>
                  {r.map((c: any, j: number) => (
                    <td key={j} style={j === 0 ? { fontWeight: 600, color: '#102f50' } : j === 4 ? { fontFamily: 'monospace', fontWeight: 600 } : undefined}>
                      {j === r.length - 1 && ['Pagado', 'Aprobado', 'Activo', 'Registrado', 'Aplicado', 'Completa'].includes(c) ? (
                        <Badge tone="green">{c}</Badge>
                      ) : j === r.length - 1 && ['Pendiente', 'Calculado', 'Revisar'].includes(c) ? (
                        <Badge tone="yellow">{c}</Badge>
                      ) : j === r.length - 1 && ['Rechazada', 'Inactivo', 'Incompleta', 'Anulado'].includes(c) ? (
                        <Badge tone="red">{c}</Badge>
                      ) : (
                        c
                      )}
                    </td>
                  ))}
                </tr>
              )}
            />
          </Card>
        </div>
      )
    }

    // 2. TARIFAS Y SUELDO: Dos opciones limpias con confirmación previa obligatoria
    if (key === 'tarifas') {
      const isFijo = worker.paymentType === 'SUELDO_FIJO'
      const isHoras = worker.paymentType === 'POR_HORAS'

      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 style={{ margin: 0, color: '#102f50', fontSize: '1.3rem', fontWeight: 800 }}>Tarifas y Sueldo de Trabajo</h2>
              <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '0.9rem' }}>
                Dos opciones de remuneración: solo una modalidad activa por trabajador · {worker.name}
              </p>
            </div>
            <button className="outline-btn" onClick={fetchProfile}>
              <RefreshCw style={{ width: 14 }} /> Actualizar datos
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20 }}>
            {/* OPCION 1: SUELDO FIJO */}
            <div
              style={{
                background: '#ffffff',
                border: isFijo ? '2.5px solid #102f50' : '1px solid #cbd5e1',
                borderRadius: 12,
                padding: '1.5rem',
                boxShadow: isFijo ? '0 6px 20px rgba(16, 47, 80, 0.08)' : 'none',
                position: 'relative',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                opacity: isFijo ? 1 : 0.75
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem' }}>
                  <div>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                      Opción 1
                    </span>
                    <h3 style={{ margin: '0.2rem 0 0', color: '#102f50', fontSize: '1.2rem', fontWeight: 800 }}>
                      Sueldo Fijo Mensual
                    </h3>
                  </div>
                  {isFijo ? (
                    <span style={{ background: '#e0f2fe', color: '#0369a1', padding: '0.3rem 0.75rem', borderRadius: 20, fontSize: '0.8rem', fontWeight: 700, border: '1px solid #bae6fd' }}>
                      ✓ MODALIDAD ACTIVA
                    </span>
                  ) : (
                    <span style={{ background: '#f1f5f9', color: '#64748b', padding: '0.3rem 0.75rem', borderRadius: 20, fontSize: '0.8rem', fontWeight: 600 }}>
                      Modalidad inactiva
                    </span>
                  )}
                </div>

                <div style={{ background: isFijo ? '#f8fafc' : '#ffffff', borderRadius: 8, padding: '1rem', border: '1px solid #e2e8f0', marginBottom: '1.25rem' }}>
                  <div style={{ marginBottom: '0.75rem' }}>
                    <span style={{ fontSize: '0.8rem', color: '#64748b', display: 'block' }}>Sueldo Fijo Mensual:</span>
                    <strong style={{ fontSize: '1.4rem', color: '#102f50', fontFamily: 'monospace' }}>
                      {describeSalary(worker.salary)}
                    </strong>
                  </div>

                  <div>
                    <span style={{ fontSize: '0.8rem', color: '#64748b', display: 'block' }}>Horario de Trabajo Contratado:</span>
                    <strong style={{ fontSize: '1rem', color: '#1e293b' }}>
                      {scheduleInput.entrada} a {scheduleInput.salida}
                    </strong>
                    <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: 2 }}>
                      Jornada regular: {scheduleInput.dias} (8 horas diarias)
                    </div>
                  </div>
                </div>

                {editingSalary && (
                  <div style={{ background: '#f0f9ff', padding: '1rem', borderRadius: 8, border: '1px solid #bae6fd', marginBottom: '1rem' }}>
                    <h4 style={{ margin: '0 0 0.75rem 0', color: '#0369a1', fontSize: '0.9rem' }}>Modificar Sueldo Fijo y Horario</h4>
                    
                    <div style={{ marginBottom: '0.75rem' }}>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#102f50', marginBottom: 4 }}>
                        Nuevo Sueldo Mensual (S/.):
                      </label>
                      <input
                        type="number"
                        step="10"
                        value={salaryInput}
                        onChange={(e) => setSalaryInput(e.target.value)}
                        style={{ width: '100%', padding: '0.5rem', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: '0.95rem', fontWeight: 600 }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.75rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#102f50', marginBottom: 4 }}>
                          Hora Entrada:
                        </label>
                        <input
                          type="time"
                          value={scheduleInput.entrada}
                          onChange={(e) => setScheduleInput({ ...scheduleInput, entrada: e.target.value })}
                          style={{ width: '100%', padding: '0.45rem', borderRadius: 6, border: '1px solid #cbd5e1' }}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, color: '#102f50', marginBottom: 4 }}>
                          Hora Salida:
                        </label>
                        <input
                          type="time"
                          value={scheduleInput.salida}
                          onChange={(e) => setScheduleInput({ ...scheduleInput, salida: e.target.value })}
                          style={{ width: '100%', padding: '0.45rem', borderRadius: 6, border: '1px solid #cbd5e1' }}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                      <button className="outline-btn" style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }} onClick={() => setEditingSalary(false)}>
                        Cancelar
                      </button>
                      <button className="primary-btn" style={{ padding: '0.4rem 0.8rem', fontSize: '0.85rem' }} onClick={requestSalaryUpdate}>
                        Guardar Cambios
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {!editingSalary && (
                <button
                  className="primary-btn"
                  onClick={() => {
                    setEditingSalary(true)
                  }}
                  style={{ width: '100%', justifyContent: 'center', marginTop: '0.5rem' }}
                >
                  <Edit2 style={{ width: 14 }} /> Editar Sueldo y Horario
                </button>
              )}
            </div>

            {/* OPCION 2: PAGO POR HORAS (tarifas agrupadas por días de la semana) */}
            {isHoras ? (
              <RateSchedulePanel worker={worker} onUpdated={fetchProfile} />
            ) : (
              <div className="ui-card ui-card-body" style={{ opacity: 0.8 }}>
                <span className="ui-subtle">Opción 2</span>
                <h3 style={{ margin: '4px 0 6px', color: 'var(--navy)', fontSize: 16 }}>Pago por horas trabajadas</h3>
                <p className="ui-subtle" style={{ margin: 0 }}>Modalidad inactiva para este trabajador.</p>
              </div>
            )}
          </div>

          <PayFrequencyPanel worker={worker} onUpdated={fetchProfile} />
        </div>
      )
    }

    // 3. PAGO MENSUAL: Tabla de horas trabajadas y semanas (Formato Cuaderno físico)
    if (key === 'pagos') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <TimesheetTable workerId={worker.id} workerName={worker.name} initialMonth="1" />
        </div>
      )
    }

    // 4. GRATIFICACIÓN: Tabla semestral idéntica a la pizarra física de Lucy
    if (key === 'gratificaciones') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <GratificationTable workerId={worker.id} workerName={worker.name} />
        </div>
      )
    }

    // 5. HORAS EXTRAS Y ADICIONALES
    if (key === 'horas-extras') {
      return (
        <Card className="tab-panel">
          <div className="card-heading">
            <div>
              <h2>Horas Extras y Adicionales</h2>
              <p>Horas adicionales trabajadas y su liquidación · {worker.name}</p>
            </div>
            <button className="primary-btn" onClick={() => handleModuleAction('horas-extras')}>
              <Plus /> Registrar horas extras
            </button>
          </div>
          <Table
            headers={['Fecha', 'Minutos extras', 'Tarifa aplicada', 'Monto calculado', 'Estado']}
            rows={(worker.overtimeList || []).map((o: any) => [
              o.fecha,
              `${o.minutos} min (${(o.minutos / 60).toFixed(1)} hrs)`,
              `S/ ${Number(o.tarifa_aplicada).toFixed(2)}`,
              `S/ ${Number(o.monto).toFixed(2)}`,
              o.estado
            ])}
          />
        </Card>
      )
    }

    // 6. DESCUENTOS
    if (key === 'descuentos') {
      return (
        <Card className="tab-panel">
          <div className="card-heading">
            <div>
              <h2>Descuentos Aplicados</h2>
              <p>Deducciones y adelantos aplicados · {worker.name}</p>
            </div>
            <button className="primary-btn" onClick={() => handleModuleAction('descuentos')}>
              <Plus /> Registrar descuento
            </button>
          </div>
          <Table
            headers={['Fecha', 'Concepto', 'Monto deducido', 'Estado', 'Observación']}
            rows={(worker.discountsList || []).map((d: any) => [
              d.fecha,
              d.concepto,
              `S/ ${Number(d.monto).toFixed(2)}`,
              d.estado,
              d.observacion || '—'
            ])}
          />
        </Card>
      )
    }

    return null
  }

  return (
    <>
      <button className="back-link" onClick={() => navigate('trabajadores')}>
        <ChevronLeft /> Volver al listado de trabajadores
      </button>

      <PageHeader
        title={worker.name}
        description="Expediente laboral y gestión de operaciones del trabajador"
        action={
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="outline-btn" onClick={fetchProfile}>
              <RefreshCw style={{ width: 14 }} /> Actualizar
            </button>
          </div>
        }
      />

      {/* Cabecera del trabajador */}
      <Card className="profile-head">
        <div className="profile-avatar">{worker.initials}</div>
        <div>
          <h2>{worker.name}</h2>
          <p>DNI {worker.dni} · {worker.role}</p>
        </div>
        <Badge tone={worker.status === 'Activo' ? 'green' : 'red'}>{worker.status}</Badge>
        <div className="profile-meta">
          <span>
            Régimen de pago
            <strong>{worker.modality}</strong>
          </span>
          <span>
            Fecha de ingreso
            <strong>{worker.joinDate}</strong>
          </span>
          <span>
            {worker.paymentType === 'SUELDO_FIJO' ? 'Sueldo mensual' : 'Tarifa por hora'}
            <strong>
              {worker.paymentType === 'SUELDO_FIJO'
                ? describeSalary(worker.salary)
                : describeHourlyRate(worker)}
            </strong>
          </span>
        </div>
      </Card>

      {/* VISTA 1: VISTA INICIAL (activeModule === null) -> Datos personales + Resumen de tiempo + Módulos principales */}
      {activeModule === null ? (
        <>
          {/* DE FRENTE: Datos personales y Resumen de tiempo */}
          <div className="profile-grid">
            <Card>
              <div className="card-heading">
                <h2>Datos personales</h2>
                {editingPersonal ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="primary-btn" style={{ padding: '4px 10px', fontSize: 11 }} onClick={handleSavePersonal}>Guardar</button>
                    <button className="outline-btn" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => setEditingPersonal(false)}>Cancelar</button>
                  </div>
                ) : (
                  <button className="text-btn" onClick={() => setEditingPersonal(true)}>Editar</button>
                )}
              </div>
              <div className="detail-row">
                <span>DNI</span>
                <strong>{worker.dni}</strong>
              </div>
              <div className="detail-row">
                <span>Nombres</span>
                <strong>{worker.nombres || worker.name.split(' ')[0]}</strong>
              </div>
              <div className="detail-row">
                <span>Apellidos</span>
                <strong>{worker.apellidos || worker.name.split(' ').slice(1).join(' ')}</strong>
              </div>
              <div className="detail-row">
                <span>Teléfono</span>
                {editingPersonal ? (
                  <input
                    value={personalForm.phone}
                    onChange={e => setPersonalForm({ ...personalForm, phone: e.target.value })}
                    style={{ padding: '4px 8px', border: '1px solid var(--line)', borderRadius: 5, fontSize: 12 }}
                  />
                ) : (
                  <strong>{worker.phone || '987 654 321'}</strong>
                )}
              </div>
              <div className="detail-row">
                <span>Correo</span>
                {editingPersonal ? (
                  <input
                    value={personalForm.email}
                    onChange={e => setPersonalForm({ ...personalForm, email: e.target.value })}
                    style={{ padding: '4px 8px', border: '1px solid var(--line)', borderRadius: 5, fontSize: 12 }}
                  />
                ) : (
                  <strong>{worker.email || '—'}</strong>
                )}
              </div>
              <div className="detail-row">
                <span>Dirección</span>
                {editingPersonal ? (
                  <input
                    value={personalForm.address}
                    onChange={e => setPersonalForm({ ...personalForm, address: e.target.value })}
                    style={{ padding: '4px 8px', border: '1px solid var(--line)', borderRadius: 5, fontSize: 12 }}
                  />
                ) : (
                  <strong>{worker.address || 'Av. Principal 123, Miraflores'}</strong>
                )}
              </div>
            </Card>

            <Card>
              <div className="card-heading">
                <div>
                  <h2>Resumen de tiempo</h2>
                  <p>Cómputo acumulado del periodo</p>
                </div>
                <Clock3 />
              </div>
              <div className="time-cards">
                <div>
                  <span>Horas esperadas</span>
                  <strong>{worker.timeSummary?.expected || '176:00'}</strong>
                </div>
                <div>
                  <span>Horas realizadas</span>
                  <strong>{worker.timeSummary?.worked || totalHorasStr}</strong>
                </div>
                <div>
                  <span>Tiempo pendiente</span>
                  <strong className="positive">{worker.timeSummary?.pending || '+00:20'}</strong>
                </div>
                <div>
                  <span>Horas extras</span>
                  <strong>{worker.timeSummary?.overtime || '02:30'}</strong>
                </div>
              </div>
            </Card>
          </div>

          {/* Módulos Principales de Gestión */}
          <div style={{ marginTop: 28, marginBottom: 14 }}>
            <h3 style={{ margin: 0, fontSize: 16, color: 'var(--navy)', fontWeight: 700 }}>Módulos Principales del Trabajador</h3>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--muted)' }}>
              Accede directamente al historial de asistencia, condiciones de sueldo/tarifa, planilla de pago y gratificación
            </p>
          </div>

          {/* CUADRADOS DE LOS 4 MÓDULOS PRINCIPALES */}
          <div className="worker-modules-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
            {workerModules.map(m => {
              const Icon = m.icon
              return (
                <div
                  key={m.key}
                  className="worker-module-card"
                  onClick={() => setActiveModule(m.key)}
                  role="button"
                  tabIndex={0}
                  style={{ cursor: 'pointer' }}
                >
                  <div className="worker-module-header">
                    <div className={`worker-module-icon ${m.tone}`}>
                      <Icon />
                    </div>
                    <div>
                      <strong>{m.title}</strong>
                      <small>{m.subtitle}</small>
                    </div>
                  </div>
                  <div className="worker-module-footer">
                    <span>{m.badge}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span>Abrir</span>
                      <ChevronRight />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Módulos complementarios */}
          <div style={{ marginTop: 20, marginBottom: 12 }}>
            <h4 style={{ margin: 0, fontSize: 13, color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Gestión Adicional
            </h4>
          </div>

          <div className="worker-modules-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
            {secondaryModules.map(m => {
              const Icon = m.icon
              return (
                <div
                  key={m.key}
                  className="worker-module-card"
                  onClick={() => setActiveModule(m.key)}
                  role="button"
                  tabIndex={0}
                  style={{ cursor: 'pointer', background: '#f8fafc' }}
                >
                  <div className="worker-module-header">
                    <div className={`worker-module-icon ${m.tone}`}>
                      <Icon />
                    </div>
                    <div>
                      <strong>{m.title}</strong>
                      <small>{m.subtitle}</small>
                    </div>
                  </div>
                  <div className="worker-module-footer">
                    <span>{m.badge}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span>Abrir</span>
                      <ChevronRight />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </>
      ) : (
        /* VISTA 2: SUBSECCIÓN ESPECÍFICA ABIERTA */
        <div className="subpage-view">
          <div className="subpage-header" style={{ marginBottom: 16 }}>
            <button className="back-btn-pill" onClick={() => setActiveModule(null)}>
              <ChevronLeft /> Volver al perfil general de {worker.name}
            </button>
          </div>

          {renderSelectedModule(activeModule)}
        </div>
      )}

      {/* DIÁLOGO EMERGENTE DE CONFIRMACIÓN OBLIGATORIA ANTES DE ACTUALIZAR SUELDO/TARIFA */}
      {confirmDialog && confirmDialog.isOpen && (
        <div className="modal-overlay" style={{ zIndex: 9999 }}>
          <div className="modal-dialog" style={{ maxWidth: 480, borderTop: '4px solid #102f50' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: '50%', background: '#fef3c7', color: '#b45309', display: 'grid', placeItems: 'center' }}>
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, color: '#102f50', fontWeight: 700 }}>
                    {confirmDialog.title}
                  </h3>
                  <small style={{ color: '#64748b' }}>Confirmación administrativa obligatoria</small>
                </div>
              </div>
              <button className="modal-close" onClick={() => setConfirmDialog(null)}><X /></button>
            </div>

            <div className="modal-body">
              <div style={{ background: '#f8fafc', padding: 14, borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 13, color: '#334155', lineHeight: 1.5 }}>
                {confirmDialog.description}
              </div>
            </div>

            <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '12px 20px' }}>
              <button
                type="button"
                className="outline-btn"
                onClick={() => setConfirmDialog(null)}
                disabled={isUpdating}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={executeConfirmedAction}
                disabled={isUpdating}
                style={{ background: '#102f50', minWidth: 150 }}
              >
                {isUpdating ? 'Actualizando...' : 'Sí, Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}


      {/* Modales de acción para el trabajador */}
      <AttendanceModal
        isOpen={activeModal === 'asistencia'}
        onClose={() => setActiveModal(null)}
        onSuccess={fetchProfile}
        employees={[worker]}
      />
      <OvertimeModal
        isOpen={activeModal === 'overtime'}
        onClose={() => setActiveModal(null)}
        onSuccess={fetchProfile}
        employees={[worker]}
      />
      <ExtraWorkModal
        isOpen={activeModal === 'extraWork'}
        onClose={() => setActiveModal(null)}
        onSuccess={fetchProfile}
        employees={[worker]}
      />
      <DiscountModal
        isOpen={activeModal === 'discount'}
        onClose={() => setActiveModal(null)}
        onSuccess={fetchProfile}
        employees={[worker]}
      />
    </>
  )
}


// ---------------- GENERIC SECTIONS ----------------
function Generic({
  section,
  navigate,
  employees,
  currentWorkerId,
  onSelectWorkerId
}: {
  section: string
  navigate: (s: string) => void
  employees: EmployeeData[]
  currentWorkerId?: string
  onSelectWorkerId?: (id: string) => void
}) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tableHeaders, setTableHeaders] = useState<string[]>([])
  const [tableRows, setTableRows] = useState<any[][]>([])
  const [stats, setStats] = useState({ stat1: '184', stat2: '+8.4%', stat3: '12' })
  const [attendanceSummary, setAttendanceSummary] = useState<{ totalHorasString: string; horaDecimal: number } | null>(null)
  const [activeModal, setActiveModal] = useState<string | null>(null)
  const [showTimesheetFormat, setShowTimesheetFormat] = useState(false)
  const [selectedTimesheetWorker, setSelectedTimesheetWorker] = useState<string>(currentWorkerId || '3')
  const toast = useToast()

  useEffect(() => {
    if (currentWorkerId) {
      setSelectedTimesheetWorker(currentWorkerId)
    }
  }, [currentWorkerId])

  const handleWorkerSelect = (id: string) => {
    setSelectedTimesheetWorker(id)
    onSelectWorkerId?.(id)
  }

  const loadSectionData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (section === 'asistencia') {
        const filters: any = { mes: 1, anio: 2026 }
        if (selectedTimesheetWorker && selectedTimesheetWorker !== 'ALL') {
          filters.trabajador_id = selectedTimesheetWorker
        }
        const [list, sum] = await Promise.all([
          attendanceService.getAll(filters),
          attendanceService.getSummary(1, 2026, selectedTimesheetWorker !== 'ALL' ? selectedTimesheetWorker : undefined)
        ])
        setTableHeaders(['Fecha', 'Trabajador', 'Hora entrada', 'Hora salida', 'Horas del día', 'Estado'])
        setTableRows(list.map(a => [a.date, a.employee, a.entry, a.exit, a.hours, a.status]))
        setAttendanceSummary(sum)
        setStats({ stat1: String(list.length), stat2: '+8.4%', stat3: '3' })
      } else if (section === 'horas-extras') {
        const list = await overtimeService.getAll()
        setTableHeaders(['Fecha', 'Trabajador', 'Minutos', 'Tarifa', 'Monto', 'Estado'])
        setTableRows(list.map(o => [o.date, o.worker, o.minutes, o.rate, o.amount, o.status]))
        setStats({ stat1: String(list.length), stat2: '+6.2%', stat3: '5' })
      } else if (section === 'trabajos-extras') {
        const list = await extraWorkService.getAll()
        setTableHeaders(['Fecha', 'Trabajador', 'Trabajo', 'Precio', 'Estado'])
        setTableRows(list.map(w => [w.date, w.worker, w.work, w.price, w.status]))
        setStats({ stat1: String(list.length), stat2: '+11.5%', stat3: '2' })
      } else if (section === 'descuentos') {
        const list = await discountService.getAll()
        setTableHeaders(['Fecha', 'Trabajador', 'Concepto', 'Monto', 'Estado'])
        setTableRows(list.map(d => [d.date, d.worker, d.concept, d.amount, d.status]))
        setStats({ stat1: String(list.length), stat2: '-4.1%', stat3: '1' })
      } else if (section === 'pagos') {
        const list = await paymentService.getAll({ mes: 1, anio: 2026 })
        setTableHeaders(['Trabajador', 'Horas trabajadas', 'Pago base', 'Horas extras', 'Trabajos extras', 'Descuentos', 'Total final', 'Estado'])
        setTableRows(list.map(p => [p.worker, p.hours, p.base, p.overtime, p.extras, p.discounts, p.total, p.status]))
        const total = list.reduce((acc, p) => acc + (Number(p.total?.replace(/[^0-9.]/g, '')) || 0), 0)
        setStats({ stat1: `S/ ${total.toLocaleString('es-PE', { minimumFractionDigits: 2 })}`, stat2: '+12.5%', stat3: '4' })
      } else if (section === 'gratificaciones') {
        const list = await gratificationService.getAll()
        const firstDetails = list[0]?.details || []
        setTableHeaders(['Mes', 'Pago por hora / sueldo', 'Horas trabajadas', 'Total del mes', 'Gratificación'])
        setTableRows(firstDetails.map((g: any) => [g.month, g.rate || '—', g.hours, g.total, g.gratification]))
        setStats({ stat1: 'S/ 1,425.00', stat2: 'Semestral', stat3: 'Calculado' })
      } else if (section === 'control') {
        const list = await timeControlService.getAll()
        setTableHeaders(['Fecha', 'Trabajador', 'Movimiento', 'Minutos', 'Saldo', 'Descripción'])
        setTableRows(list.map(m => [m.date, m.worker, m.movementLabel, m.minutesFormatted, m.balanceFormatted, m.description]))
        setStats({ stat1: `${list.length} movimientos`, stat2: 'Equilibrado', stat3: '0' })
      } else if (section === 'calendario') {
        const list = await calendarService.getAll()
        setTableHeaders(['Nombre del evento', 'Fecha inicio', 'Fecha fin', 'Tipo', 'Estado'])
        setTableRows(list.map(c => [c.name, c.startDate, c.endDate, c.type, c.status]))
        setStats({ stat1: `${list.length} fechas`, stat2: '2026', stat3: 'Activo' })
      } else if (section === 'reportes') {
        const rep = await reportService.getGeneralReport(1, 2026)
        setTableHeaders(['Trabajador', 'Cargo', 'Modalidad', 'Base', 'Extras', 'Trabajos', 'Descuentos', 'Total neto'])
        setTableRows((rep.workerBreakdown || []).map((w: any) => [
          w.worker, w.cargo, w.tipo_pago === 'SUELDO_FIJO' ? 'Sueldo fijo' : 'Por horas',
          w.base, w.overtime, w.extras, w.discounts, w.total
        ]))
        setStats({ stat1: rep.summary?.totalPayroll || 'S/ 18,420.00', stat2: `${rep.summary?.workedHoursStr} hrs`, stat3: `${rep.summary?.activeWorkers} activos` })
      } else {
        // Configuración o Usuarios
        const users = await authService.getUsers()
        setTableHeaders(['ID', 'Nombre de usuario', 'Correo electrónico', 'Rol', 'Estado'])
        setTableRows((users.data || []).map((u: any) => [u.id, u.nombre, u.email, u.rol, u.estado]))
        setStats({ stat1: `${users.data?.length || 2} usuarios`, stat2: 'Activos', stat3: '0' })
      }
    } catch (err: any) {
      setError(err.message || 'No fue posible conectar con el backend.')
    } finally {
      setLoading(false)
    }
  }, [section, selectedTimesheetWorker])

  useEffect(() => {
    loadSectionData()
  }, [loadSectionData])

  const descMap: Record<string, string> = {
    asistencia: 'Control y seguimiento de la jornada laboral',
    'horas-extras': 'Aprueba y gestiona las horas adicionales trabajadas',
    'trabajos-extras': 'Catálogo y registro de servicios adicionales',
    descuentos: 'Administra los descuentos aplicados al personal',
    pagos: 'Consulta y procesa la liquidación mensual del personal',
    gratificaciones: 'Calcula y revisa las gratificaciones semestrales',
    control: 'Seguimiento de tiempos pendientes y recuperados',
    calendario: 'Feriados, campañas y fechas especiales',
    reportes: 'Reportes ejecutivos consolidados',
    configuracion: 'Administra la configuración del sistema',
    usuarios: 'Gestión de roles y permisos de acceso',
    empresa: 'Encabezado de boletas y reportes'
  }

  const handleActionButton = () => {
    if (section === 'asistencia') setActiveModal('asistencia')
    else if (section === 'horas-extras') setActiveModal('overtime')
    else if (section === 'trabajos-extras') setActiveModal('extraWork')
    else if (section === 'descuentos') setActiveModal('discount')
    else if (section === 'pagos') navigate('resumen-pago')
    else if (section === 'calendario') setActiveModal('calendar')
    else if (section === 'trabajadores') setActiveModal('employee')
    else toast.info(`Módulo de ${titles[section]} listo y sincronizado.`)
  }

  return (
    <>
      <PageHeader
        title={titles[section]}
        description={descMap[section] || 'Administra los registros del sistema'}
        action={
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            {section === 'asistencia' && (
              <button
                className={showTimesheetFormat ? 'primary-btn' : 'outline-btn'}
                onClick={() => setShowTimesheetFormat(!showTimesheetFormat)}
                style={{ fontWeight: 600 }}
              >
                📑 {showTimesheetFormat ? 'Ver marcaciones del mes' : 'Ver Ficha de Horas (Cuaderno)'}
              </button>
            )}
            <button className="primary-btn" onClick={handleActionButton}>
              <Plus /> {section === 'pagos' ? 'Liquidar un período' : 'Nuevo registro'}
            </button>
          </div>
        }
      />

      {/* Barra Unificada de Selección de Trabajador para Asistencia, Pagos y Gratificaciones */}
      {(section === 'asistencia' || section === 'pagos' || section === 'gratificaciones') && employees && employees.length > 0 && (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          background: '#ffffff',
          padding: '12px 18px',
          borderRadius: 'var(--radius)',
          border: '1px solid var(--line)',
          marginBottom: 16,
          boxShadow: '0 2px 6px rgba(16,47,80,0.03)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users style={{ width: 16, height: 16, color: 'var(--navy)' }} />
              <strong style={{ fontSize: 13, color: 'var(--navy)' }}>Trabajador en consulta:</strong>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {employees.slice(0, 4).map(emp => {
                const isSelected = selectedTimesheetWorker === emp.id
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => handleWorkerSelect(emp.id)}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 20,
                      fontSize: 12,
                      fontWeight: 600,
                      border: isSelected ? '1.5px solid #102f50' : '1px solid var(--line)',
                      background: isSelected ? '#102f50' : '#f8fafc',
                      color: isSelected ? '#ffffff' : 'var(--navy)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      transition: 'all 0.15s ease'
                    }}
                  >
                    <span>{emp.name}</span>
                    <small style={{ opacity: isSelected ? 0.9 : 0.65, fontSize: 10 }}>
                      ({emp.paymentType === 'POR_HORAS' ? 'Horas' : 'Fijo'})
                    </small>
                  </button>
                )
              })}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>Seleccionar otro:</span>
            <select
              value={selectedTimesheetWorker}
              onChange={(e) => handleWorkerSelect(e.target.value)}
              style={{ padding: '6px 12px', borderRadius: 8, border: '1.5px solid var(--sky)', fontSize: 12, fontWeight: 700, color: 'var(--navy)', cursor: 'pointer' }}
            >
              {employees.map(emp => (
                <option key={emp.id} value={emp.id}>{emp.name} — {emp.role}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {section === 'gratificaciones' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <GratificationTable workerId={selectedTimesheetWorker || '3'} />
        </div>
      ) : section === 'pagos' ? (
        <TimesheetTable
          workerId={selectedTimesheetWorker}
          showWorkerSelector={false}
          employees={employees}
          onSelectWorker={(id) => handleWorkerSelect(id)}
        />
      ) : showTimesheetFormat && section === 'asistencia' ? (
        <TimesheetTable
          workerId={selectedTimesheetWorker}
          showWorkerSelector={false}
          employees={employees}
          onSelectWorker={(id) => handleWorkerSelect(id)}
        />
      ) : (
        <>
          <div className="stats-grid compact">
            <Stat
              icon={Clock3}
              label={section === 'pagos' ? 'Total periodo' : 'Registros del mes'}
              value={stats.stat1}
              note="Actualizado desde MySQL"
            />
            <Stat
              icon={TrendingUp}
              label="Variación mensual"
              value={stats.stat2}
              note="Cálculo backend"
              tone="mint"
            />
            <Stat
              icon={Gauge}
              label="Pendientes"
              value={stats.stat3}
              note="Requieren revisión"
              tone="yellow"
            />
          </div>

          <Card>
            <div className="toolbar">
              <div className="search">
                <Search />
                <input placeholder="Buscar en registros..." />
              </div>
              <select><option>Mes: Enero 2026</option></select>
              <button className="outline-btn" onClick={loadSectionData}>
                <RefreshCw style={{ width: 14 }} /> Actualizar
              </button>
              <button className="outline-btn" onClick={() => toast.info('Exportación generada')}>
                Exportar <Download />
              </button>
            </div>

            {loading ? (
              <LoadingState message={`Cargando ${titles[section].toLowerCase()}...`} />
            ) : error ? (
              <ErrorState message={error} onRetry={loadSectionData} />
            ) : tableRows.length === 0 ? (
              <EmptyState
                title={`No se encontraron registros de ${titles[section].toLowerCase()}`}
                description="No hay información para este periodo en la base de datos."
                action={<button className="primary-btn" onClick={handleActionButton}><Plus /> Crear registro</button>}
              />
            ) : (
              <Table
                headers={tableHeaders}
                rows={tableRows}
                renderRow={(r: any[], i: number) => (
                  <tr key={i}>
                    {r.map((c: any, j: number) => (
                      <td key={j}>
                        {j === r.length - 1 && ['Pagado', 'Aprobado', 'Activo', 'Registrado', 'Aplicado', 'Completa'].includes(c) ? (
                          <Badge tone="green">{c}</Badge>
                        ) : j === r.length - 1 && ['Pendiente', 'Calculado', 'Revisar'].includes(c) ? (
                          <Badge tone="yellow">{c}</Badge>
                        ) : j === r.length - 1 && ['Rechazada', 'Inactivo', 'Anulado'].includes(c) ? (
                          <Badge tone="red">{c}</Badge>
                        ) : (
                          c
                        )}
                      </td>
                    ))}
                  </tr>
                )}
              />
            )}
          </Card>

          {section === 'asistencia' && attendanceSummary && (
            <div className="summary-bar">
              <strong>TOTAL HORAS DEL MES: <span>{attendanceSummary.totalHorasString}</span></strong>
              <span>Hora decimal calculada: <b>{attendanceSummary.horaDecimal}</b></span>
            </div>
          )}
        </>
      )}


      {/* Modales de acción por sección */}
      <AttendanceModal
        isOpen={activeModal === 'asistencia'}
        onClose={() => setActiveModal(null)}
        onSuccess={loadSectionData}
        employees={employees}
      />
      <OvertimeModal
        isOpen={activeModal === 'overtime'}
        onClose={() => setActiveModal(null)}
        onSuccess={loadSectionData}
        employees={employees}
      />
      <ExtraWorkModal
        isOpen={activeModal === 'extraWork'}
        onClose={() => setActiveModal(null)}
        onSuccess={loadSectionData}
        employees={employees}
      />
      <DiscountModal
        isOpen={activeModal === 'discount'}
        onClose={() => setActiveModal(null)}
        onSuccess={loadSectionData}
        employees={employees}
      />
      <CalendarModal
        isOpen={activeModal === 'calendar'}
        onClose={() => setActiveModal(null)}
        onSuccess={loadSectionData}
      />
    </>
  )
}

// Secciones que trabajan sobre un trabajador: empiezan con el buscador vacío.
const WORKER_SECTIONS = ['pagos', 'asistencia', 'gratificaciones', 'trabajos-extras', 'descuentos', 'resumen-pago']

// ---------------- MAIN PAGE ----------------
export default function Page() {
  const [section, setSection] = useState('pagos')
  // Vuelve a montar el panel del reloj después de vincular o desvincular.
  const [clockKey, setClockKey] = useState(0)
  // Datos sugeridos que una sección le pasa a otra (p. ej. Liquidación → Descuentos).
  const [formPrefill, setFormPrefill] = useState<{ section: string; data: FormPrefill } | null>(null)
  const [mobileOpen, setMobileOpen] = useState(false)
  // Cada sección empieza sin trabajador: se elige con el buscador.
  const [selectedWorkerId, setSelectedWorkerId] = useState('')
  const [currentUser, setCurrentUser] = useState<User | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [sideDropdownOpen, setSideDropdownOpen] = useState(false)
  const sideDropdownRef = useRef<HTMLDivElement>(null)
  const [employeesList, setEmployeesList] = useState<EmployeeData[]>([])

  // Cerrar menú desglosable de usuario al hacer click fuera
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (sideDropdownRef.current && !sideDropdownRef.current.contains(e.target as Node)) {
        setSideDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const normalizedEmployees = useMemo(() => {
    return employeesList.map(e => ({
      id: String(e.id),
      dni: e.dni,
      nombres: e.nombres || e.name?.split(' ')[0] || 'Personal',
      apellidos: e.apellidos || e.name?.split(' ').slice(1).join(' ') || '',
      name: e.name || `${e.nombres} ${e.apellidos}`,
      cargo: e.role || 'Personal',
      tipo_pago: e.paymentType || (e.modality === 'Sueldo fijo' ? 'SUELDO_FIJO' : 'POR_HORAS'),
      sueldo_mensual: e.salary,
      tarifa_hora_regular: e.rate,
      frecuencia_pago: e.payFrequency || null,
      status: e.status
    }))
  }, [employeesList])

  // Cargar usuario guardado y verificar autenticación al inicio (exigiendo login al ingresar al host)
  useEffect(() => {
    const stored = authService.getStoredUser()
    const token = typeof window !== 'undefined' ? sessionStorage.getItem('rrhh_token') : null
    if (stored && token) {
      setCurrentUser(stored)
    } else {
      authService.logout()
      setCurrentUser(null)
    }
    setAuthChecked(true)
  }, [])

  // Si el backend invalida la sesión (expirada, usuario desactivado), volver al login.
  useEffect(() => {
    const onUnauthorized = () => {
      authService.logout()
      setCurrentUser(null)
    }
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  }, [])

  const refreshEmployees = useCallback(() => {
    employeeService.getAll().then(data => {
      setEmployeesList(data || [])
    })
  }, [])

  // La lista global debe recargarse después del login y no solo durante el primer montaje.
  useEffect(() => {
    if (currentUser) refreshEmployees()
  }, [currentUser, refreshEmployees])

  // Datos de la empresa para el encabezado de los reportes impresos.
  useEffect(() => {
    if (currentUser && !currentUser.mustChangePassword) companyService.load()
  }, [currentUser])

  // Si el trabajador elegido ya no existe (p. ej. se eliminó), se vuelve al buscador.
  // Nunca se elige uno automáticamente.
  useEffect(() => {
    if (!selectedWorkerId || employeesList.length === 0) return
    const selectedExists = employeesList.some(employee => String(employee.id) === String(selectedWorkerId))
    if (!selectedExists) setSelectedWorkerId('')
  }, [employeesList, selectedWorkerId])

  const navigate = (s: string) => {
    // Entrar a una sección desde el menú empieza sin trabajador (se busca y elige).
    if (s !== section) setSelectedWorkerId('')
    setSection(s)
    setMobileOpen(false)
  }

  const handleLogout = () => {
    authService.logout()
    setCurrentUser(null)
  }

  if (!authChecked) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
        <LoadingState message="Iniciando sistema de Recursos Humanos..." />
      </div>
    )
  }

  if (!currentUser) {
    return (
      <ToastProvider>
        <LoginPage onLoginSuccess={(u) => setCurrentUser(u)} />
      </ToastProvider>
    )
  }

  // Contraseña temporal: primero debe crear la suya.
  if (currentUser.mustChangePassword) {
    return (
      <ToastProvider>
        <ChangePasswordGate user={currentUser} onDone={u => setCurrentUser(u)} onLogout={handleLogout} />
      </ToastProvider>
    )
  }

  return (
    <ToastProvider>
      {/* Atajo oculto: mantener la M abre "Relojes de asistencia" (solo administrador) */}
      <ClockShortcut isAdmin={currentUser.rol === 'Administrador'} onOpen={() => navigate('relojes')} />
      <div className="app-shell">
        <aside className={`sidebar ${mobileOpen ? 'open' : ''}`}>
          <div className="brand">
            <div className="brand-mark"><Sparkles /></div>
            <div>
              <strong>SISTEMA <span style={{ color: '#0ea5e9' }}>RRHH</span></strong>
              <small>Recursos Humanos</small>
            </div>
            <button className="close-sidebar" onClick={() => setMobileOpen(false)}><X /></button>
          </div>

          {sidebarGroups.map((group, i) => (
            <div key={group.title}>
              <div className={i === 0 ? 'side-label' : 'side-label config-label'}>{group.title}</div>
              <nav aria-label={group.title}>
                {group.items.filter(item => !item.adminOnly || currentUser.rol === 'Administrador').map(({ label, icon: Icon, key }) => (
                  <button
                    key={key}
                    className={section === key ? 'active' : ''}
                    onClick={() => navigate(key)}
                  >
                    <Icon />
                    {label}
                  </button>
                ))}
              </nav>
            </div>
          ))}

          <div className="sidebar-bottom" ref={sideDropdownRef} style={{ position: 'relative' }}>
            <div
              className="side-user"
              onClick={() => setSideDropdownOpen(prev => !prev)}
              style={{ cursor: 'pointer' }}
              title="Menú de usuario"
            >
              <span className="avatar" style={{ overflow: 'hidden', padding: 0, display: 'grid', placeItems: 'center' }}>
                <img
                  src={getAvatarUrl(currentUser.avatar)}
                  alt="Avatar"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </span>
              <div>
                <strong>{currentUser.nombre}</strong>
                <small>{currentUser.rol === 'Administrador' ? 'Administrador General' : 'Administrador RRHH'}</small>
              </div>
              <ChevronDown style={{ marginLeft: 'auto', width: 14, color: '#93adc1', transform: sideDropdownOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
            </div>

            {sideDropdownOpen && (
              <div
                style={{
                  position: 'absolute',
                  bottom: 'calc(100% + 8px)',
                  left: 0,
                  right: 0,
                  background: '#153d61',
                  borderRadius: 10,
                  border: '1px solid #2a5576',
                  boxShadow: '0 10px 25px rgba(0,0,0,0.3)',
                  zIndex: 9999,
                  overflow: 'hidden',
                  padding: '4px 0'
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSideDropdownOpen(false)
                    navigate('configuracion')
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 14px',
                    background: 'transparent',
                    border: 'none',
                    color: '#ffffff',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = '#1b466d')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  <Settings style={{ width: 15, height: 15, color: '#60c8e9' }} />
                  <span>Configuración</span>
                </button>

                <div style={{ height: 1, background: '#2a5576', margin: '3px 0' }} />

                <button
                  type="button"
                  onClick={() => {
                    setSideDropdownOpen(false)
                    handleLogout()
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 14px',
                    background: 'transparent',
                    border: 'none',
                    color: '#f87171',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    textAlign: 'left'
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(239,68,68,0.15)')}
                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                >
                  <LogOut style={{ width: 15, height: 15, color: '#f87171' }} />
                  <span>Cerrar sesión</span>
                </button>
              </div>
            )}
          </div>
        </aside>

        <main className="main">
          {/* Botón flotante exclusivo para pantallas móviles cuando la barra lateral está oculta */}
          <button
            className="menu-btn-mobile"
            onClick={() => setMobileOpen(true)}
            title="Abrir menú de navegación"
          >
            <Menu style={{ width: 20, height: 20 }} />
          </button>

          <div className="page-content">
            {WORKER_SECTIONS.includes(section) && !selectedWorkerId ? (
              <WorkerSelectPrompt key={section} section={section} employees={normalizedEmployees} onSelectWorker={(id) => setSelectedWorkerId(id)} />
            ) : section === 'pagos' ? (
              <TimesheetTable
                workerId={selectedWorkerId}
                employees={normalizedEmployees}
                onSelectWorker={(id) => setSelectedWorkerId(id)}
              />
            ) : section === 'asistencia' ? (
              <AttendanceView
                workerId={selectedWorkerId}
                employees={normalizedEmployees}
                onSelectWorker={(id) => setSelectedWorkerId(id)}
              />
            ) : section === 'gratificaciones' ? (
              <GratificationTable
                workerId={selectedWorkerId}
                employees={normalizedEmployees}
                onSelectWorker={(id) => setSelectedWorkerId(id)}
              />
            ) : section === 'trabajos-extras' ? (
              <ExtraWorksView
                workerId={selectedWorkerId}
                employees={normalizedEmployees}
                onSelectWorker={(id) => setSelectedWorkerId(id)}
                prefill={formPrefill?.section === 'trabajos-extras' ? formPrefill.data : null}
                onPrefillUsed={() => setFormPrefill(null)}
                onBack={() => setSection('resumen-pago')}
              />
            ) : section === 'descuentos' ? (
              <DiscountsView
                workerId={selectedWorkerId}
                employees={normalizedEmployees}
                onSelectWorker={(id) => setSelectedWorkerId(id)}
                prefill={formPrefill?.section === 'descuentos' ? formPrefill.data : null}
                onPrefillUsed={() => setFormPrefill(null)}
                onBack={() => setSection('resumen-pago')}
              />
            ) : section === 'resumen-pago' ? (
              <PayrollSummaryView
                workerId={selectedWorkerId}
                employees={normalizedEmployees}
                onSelectWorker={(id) => setSelectedWorkerId(id)}
                onNavigateToSection={(s, prefill) => {
                  // Mismo trabajador; si hay datos sugeridos, el formulario de destino se llena con ellos.
                  setFormPrefill(prefill ? { section: s, data: prefill } : null)
                  setSection(s)
                }}
              />
            ) : section === 'trabajadores' ? (
              <EmployeesManagementView
                onSelectWorkerForPayroll={(id) => {
                  setSelectedWorkerId(id)
                  setSection('pagos')
                }}
                onSelectWorkerForAttendance={(id) => {
                  setSelectedWorkerId(id)
                  setSection('asistencia')
                }}
                onRefreshGlobalEmployees={refreshEmployees}
              />
            ) : section === 'relojes' ? (
              currentUser.rol === 'Administrador' ? (
                <div className="ui-stack">
                  <div>
                    <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: 'var(--navy)' }}>Relojes de asistencia</h1>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
                      Conexión con el reloj biométrico. Esta sección no está en el menú: se abre manteniendo presionada la tecla M.
                    </p>
                  </div>
                  <ClockDevices onChanged={() => setClockKey(k => k + 1)} />
                  <BiometricPanel key={clockKey} isAdmin />
                </div>
              ) : <div className="ui-alert warn">Solo el administrador puede ver la configuración de relojes.</div>
            ) : section === 'fog' ? (
              currentUser.rol === 'Administrador' ? <FogMonitoringView /> : <div className="ui-alert warn">Acceso exclusivo de administración.</div>
            ) : section === 'usuarios' ? (
              currentUser.rol === 'Administrador'
                ? <UsersView currentUser={currentUser} />
                : <div className="ui-alert warn">Solo el administrador puede gestionar los usuarios del sistema.</div>
            ) : section === 'empresa' ? (
              currentUser.rol === 'Administrador'
                ? <CompanyView />
                : <div className="ui-alert warn">Solo el administrador puede cambiar los datos de la empresa.</div>
            ) : section === 'configuracion' ? (
              <SystemConfigView
                currentUser={currentUser}
                onUpdateCurrentUser={(updated) => setCurrentUser(updated)}
              />
            ) : (
              <TimesheetTable
                workerId={selectedWorkerId}
                employees={normalizedEmployees}
                onSelectWorker={(id) => setSelectedWorkerId(id)}
              />
            )}
          </div>
        </main>
      </div>
    </ToastProvider>
  )
}
