import { request } from './api'

export type PayFrequency = 'SEMANAL' | 'MENSUAL'
export type PeriodStatus = 'PAGADO' | 'PENDIENTE' | 'FUTURO' | 'BLOQUEADO'

export interface PayPeriod {
  frecuencia: PayFrequency
  inicio: string
  fin: string
  natural_inicio: string
  natural_fin: string
  parcial: boolean
  mes: number
  anio: number
  etiqueta: string
  estado?: PeriodStatus
  total?: number | null
  actual?: boolean
}

export interface PayrollPreview {
  periodo: PayPeriod
  trabajador: { id: string; dni: string; nombre: string; cargo: string; tipoPago: 'SUELDO_FIJO' | 'POR_HORAS' }
  estado: 'PAGADO' | 'PENDIENTE'
  pago: { id: string; fechaPago: string; pagadoPor: string } | null
  base: {
    tipo: 'SUELDO_FIJO' | 'POR_HORAS'
    importe: number
    minutos: number
    horas: string
    dias: number
    sueldoMensual?: number
    /** Sueldo fijo: sugerencias que NO se aplican solas (la dueña decide). */
    sugerencias?: {
      prorrateo?: { dias: number; proporcional: number; sugerido: number }
      tiempo?: { saldoMinutos: number; valorHora: number; monto: number; faltas: number; tardanzas: number }
    } | null
    grupos: Array<{ descripcion: string; tarifa: number; dias: number; minutos: number; horas: string; importe: number }>
    detalleDias: Array<{
      id: number; fecha: string; dia: string; entrada: string; salida: string; minutos: number; horas: string
      tarifa: number; origenTarifa: string; importe: number
    }>
  }
  horasExtra: { total: number; items: Array<{ id: number; fecha: string; horas: string; tarifa: number; monto: number; observacion: string }> }
  trabajosExtra: { total: number; items: Array<{ id: number; fecha: string; trabajo: string; monto: number; observacion: string }> }
  descuentos: {
    aplicado: number
    totalPendiente: number
    maximoAplicable: number
    saldoRestante?: number
    pendientes: Array<{ id: number; concepto: string; fecha: string; monto: number; amortizado: number; saldo: number; observacion: string }>
    detalle: Array<{ id: number; concepto: string; fecha: string; monto: number }>
  }
  bruto: number
  neto: number
  errores: string[]
  advertencias: string[]
  puedeConfirmar: boolean
}

/** Pago confirmado o anulado de un trabajador. */
export interface WorkerPayment {
  id: string
  frecuencia: PayFrequency
  periodoInicio: string
  periodoFin: string
  pagoBase: number
  horasExtras: number
  trabajosExtras: number
  descuentos: number
  total: number
  fechaPago: string | null
  pagadoPor: string | null
  anulado: boolean
  anuladoAt: string | null
  anuladoPor: string | null
  motivoAnulacion: string | null
}

export const payrollService = {
  /** Pagos del trabajador (confirmados y anulados). */
  async listPayments(trabajadorId: string): Promise<WorkerPayment[]> {
    const res = await request<{ data: WorkerPayment[] }>(`/payroll/payments?trabajador_id=${encodeURIComponent(trabajadorId)}`)
    return res.data || []
  },

  /** Anula un pago confirmado (con motivo). Un pago anulado no se puede reactivar. */
  async annul(pagoId: string, motivo: string): Promise<void> {
    await request(`/payroll/payments/${encodeURIComponent(pagoId)}/annul`, { method: 'POST', body: JSON.stringify({ motivo }) })
  },

  async listPeriods(trabajadorId: string, anio: number, frecuencia?: PayFrequency | ''): Promise<PayPeriod[]> {
    const params = new URLSearchParams({ trabajador_id: trabajadorId, anio: String(anio) })
    if (frecuencia) params.append('frecuencia', frecuencia)
    const res = await request<{ data: PayPeriod[] }>(`/payroll/periods?${params.toString()}`)
    return res.data
  },

  async preview(trabajadorId: string, periodoInicio: string, descuento?: number): Promise<PayrollPreview> {
    const params = new URLSearchParams({ trabajador_id: trabajadorId, periodo_inicio: periodoInicio })
    if (descuento !== undefined) params.append('descuento', String(descuento))
    const res = await request<{ data: PayrollPreview }>(`/payroll/preview?${params.toString()}`)
    return res.data
  },

  /** total_esperado es el neto que vio el usuario: si cambió, el backend rechaza el pago. */
  async confirm(trabajadorId: string, periodoInicio: string, descuentoAplicado: number, totalEsperado: number): Promise<PayrollPreview> {
    const res = await request<{ data: PayrollPreview }>('/payroll/confirm', {
      method: 'POST',
      body: JSON.stringify({
        trabajador_id: trabajadorId,
        periodo_inicio: periodoInicio,
        descuento_aplicado: descuentoAplicado,
        total_esperado: totalEsperado
      })
    })
    return res.data
  }
}

export const WEEKDAYS = ['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB', 'DOM'] as const
export type Weekday = typeof WEEKDAYS[number]
export const WEEKDAY_LABELS: Record<Weekday, string> = {
  LUN: 'Lunes', MAR: 'Martes', MIE: 'Miércoles', JUE: 'Jueves', VIE: 'Viernes', SAB: 'Sábado', DOM: 'Domingo'
}
export const WEEKDAY_SHORT: Record<Weekday, string> = {
  LUN: 'Lun', MAR: 'Mar', MIE: 'Mié', JUE: 'Jue', VIE: 'Vie', SAB: 'Sáb', DOM: 'Dom'
}

export function formatDmy(iso: string | null | undefined) {
  if (!iso) return '—'
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}

export function formatMoney(value: number | null | undefined) {
  return `S/ ${Number(value || 0).toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export const FREQUENCY_LABEL: Record<PayFrequency, string> = { SEMANAL: 'Semanal', MENSUAL: 'Mensual' }

/** Texto de la tarifa de un trabajador por horas: una tarifa, un rango (varía según el día) o "Sin tarifa". */
export function describeHourlyRate(worker: { rateMin?: number; rateMax?: number; rate?: number; rateSchedule?: { grupos: Array<{ tarifa: number }> } | null }, suffix = '/h') {
  const fromGroups = worker.rateSchedule?.grupos?.map(g => g.tarifa) || []
  const min = fromGroups.length ? Math.min(...fromGroups) : worker.rateMin ?? worker.rate
  const max = fromGroups.length ? Math.max(...fromGroups) : worker.rateMax ?? worker.rate
  if (min == null || max == null) return 'Sin tarifa'
  return min === max ? `${formatMoney(min)} ${suffix}` : `${formatMoney(min)} – ${Number(max).toFixed(2)} ${suffix}`
}

export function describeSalary(salary: number | null | undefined, suffix = '') {
  return salary != null && salary > 0 ? `${formatMoney(salary)}${suffix}` : 'Sin sueldo registrado'
}
