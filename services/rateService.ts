import { request } from './api'

export interface RateItem {
  id: string
  profile: string
  worker: string
  days: string
  rate: string
  rawRate: number
  from: string
  to: string
  status: string
}

export const rateService = {
  async getAll(): Promise<RateItem[]> {
    try {
      const res = await request<{ success: boolean; data: RateItem[] }>('/rates')
      return res.data || []
    } catch {
      return [
        { id: '1', profile: 'Personal Operativo', worker: 'Carlos Mendoza', days: 'Lunes - Viernes', rate: 'S/ 6.00', rawRate: 6, from: '01/01/2026', to: 'Vigente', status: 'Activo' },
        { id: '2', profile: 'Personal Operativo', worker: 'Carlos Mendoza', days: 'Sábado', rate: 'S/ 7.00', rawRate: 7, from: '01/01/2026', to: 'Vigente', status: 'Activo' },
        { id: '3', profile: 'Personal Operativo', worker: 'Carlos Mendoza', days: 'Domingo', rate: 'S/ 8.00', rawRate: 8, from: '01/01/2026', to: 'Vigente', status: 'Activo' }
      ]
    }
  },

  async getProfiles(): Promise<any[]> {
    try {
      const res = await request<{ success: boolean; data: any[] }>('/rates/profiles')
      return res.data || []
    } catch {
      return []
    }
  },

  async create(data: { perfil_id?: number; trabajador_id?: number; dias_aplicables: string; tarifa_por_hora: number; fecha_inicio: string }): Promise<any> {
    return await request('/rates', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  }
}
