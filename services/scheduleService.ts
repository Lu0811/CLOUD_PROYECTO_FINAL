import { request } from './api'

export const scheduleService = {
  async getAll(filters: { trabajador_id?: string } = {}): Promise<any[]> {
    try {
      const params = new URLSearchParams()
      if (filters.trabajador_id) params.append('trabajador_id', filters.trabajador_id)
      const res = await request<{ success: boolean; data: any[] }>(`/schedules?${params.toString()}`)
      return res.data || []
    } catch {
      return []
    }
  },

  async save(data: { trabajador_id: number | string; dia_semana: string; hora_entrada_esperada: string; hora_salida_esperada: string; fecha_inicio_vigencia?: string }): Promise<any> {
    return await request('/schedules', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  }
}
