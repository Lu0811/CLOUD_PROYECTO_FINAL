import { request } from './api'

export interface OvertimeItem {
  id: string
  workerId: string
  date: string
  rawDate?: string
  worker: string
  minutes: string
  rawMinutes?: number
  rate: string
  rawRate?: number
  amount: string
  rawAmount?: number
  status: string
  observation?: string
}

export const overtimeService = {
  async getAll(filters: { trabajador_id?: string; estado?: string } = {}): Promise<OvertimeItem[]> {
    try {
      const params = new URLSearchParams()
      if (filters.trabajador_id) params.append('trabajador_id', filters.trabajador_id)
      if (filters.estado) params.append('estado', filters.estado)

      const res = await request<{ success: boolean; data: OvertimeItem[] }>(`/overtime?${params.toString()}`)
      return res.data || []
    } catch {
      return []
    }
  },

  async register(data: { trabajador_id: number | string; fecha: string; minutos: number; observacion?: string; tarifa_aplicada?: number }): Promise<any> {
    return await request('/overtime', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  },

  async updateStatus(id: string, estado: string): Promise<any> {
    return await request(`/overtime/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ estado })
    })
  }
}
