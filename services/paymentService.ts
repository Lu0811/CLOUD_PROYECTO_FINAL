import { request } from './api'

export interface PaymentItem {
  id: string
  workerId: string
  worker: string
  role?: string
  hours: string
  base: string
  overtime: string
  extras: string
  discounts: string
  total: string
  status: string
  paymentDate?: string
  paidBy?: string
  rawBase?: number
  rawOvertime?: number
  rawExtras?: number
  rawDiscounts?: number
  rawTotal?: number
  isLocked?: boolean
}

export interface PaymentHistoryItem {
  id: number
  paymentId: number
  workerId: number
  worker: string
  month: number
  year: number
  frequency?: 'SEMANAL' | 'MENSUAL'
  periodStart?: string
  periodEnd?: string
  previousStatus: string
  newStatus: string
  amount: number
  user: string
  dateTime: string
  observation?: string
}

export const paymentService = {
  async getAll(filters: { mes?: number; anio?: number; estado?: string } = {}): Promise<PaymentItem[]> {
    try {
      const params = new URLSearchParams()
      if (filters.mes) params.append('mes', String(filters.mes))
      if (filters.anio) params.append('anio', String(filters.anio))
      if (filters.estado) params.append('estado', filters.estado)

      const res = await request<{ success: boolean; data: PaymentItem[] }>(`/payments?${params.toString()}`)
      return res.data || []
    } catch {
      return []
    }
  },

  async getHistory(filters: { trabajador_id?: string | number; mes?: number; anio?: number } = {}): Promise<PaymentHistoryItem[]> {
    const params = new URLSearchParams()
    if (filters.trabajador_id) params.append('trabajador_id', String(filters.trabajador_id))
    if (filters.mes) params.append('mes', String(filters.mes))
    if (filters.anio) params.append('anio', String(filters.anio))
    const res = await request<{ success: boolean; data: any[] }>(`/payments/history?${params.toString()}`)
    return (res.data || []).map(row => ({
      id: Number(row.id),
      paymentId: Number(row.pago_id),
      workerId: Number(row.trabajador_id),
      worker: row.trabajador,
      month: Number(row.mes),
      year: Number(row.anio),
      frequency: row.frecuencia,
      periodStart: row.periodo_inicio,
      periodEnd: row.periodo_fin,
      previousStatus: row.estado_anterior,
      newStatus: row.estado_nuevo,
      amount: Number(row.monto || 0),
      user: row.usuario_nombre || 'Usuario del sistema',
      dateTime: row.fecha_hora,
      observation: row.observacion
    }))
  }
}
