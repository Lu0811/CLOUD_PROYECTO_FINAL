import { request } from './api'

export interface GratificationRow {
  mes: string
  tarifa_hora: number
  horas_trabajadas: string
  pago_base_mes: number
  gratificacion_mes: number
}

export interface WorkerGratificationData {
  worker: {
    id: string
    dni: string
    name: string
    cargo: string
    tipo_pago: 'FIJO' | 'POR_HORAS'
  }
  anio: number
  periodo: string
  periodoLabel: string
  total: number
  roundedTotal: number
  estado: string
  receiptText: string
  rows: GratificationRow[]
}

export const gratificationService = {
  async getAll(filters: { anio?: number; periodo?: string } = {}): Promise<any[]> {
    try {
      const params = new URLSearchParams()
      if (filters.anio) params.append('anio', String(filters.anio))
      if (filters.periodo) params.append('periodo', filters.periodo)

      const res = await request<{ success: boolean; data: any[] }>(`/gratifications?${params.toString()}`)
      return res.data || []
    } catch {
      return []
    }
  },

  async getWorkerGratification(
    workerId: string | number,
    anio: number = 2026,
    periodo: string = 'JULIO'
  ): Promise<WorkerGratificationData | null> {
    try {
      const res = await request<{ success: boolean; data: WorkerGratificationData }>(
        `/gratifications/worker/${workerId}?anio=${anio}&periodo=${periodo}`
      )
      return res.data || null
    } catch (err) {
      console.error('Error fetching worker gratification:', err)
      return null
    }
  },

  async calculate(data: { trabajador_id: number | string; anio?: number; periodo?: string }): Promise<any> {
    return await request('/gratifications/calculate', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  }
}

