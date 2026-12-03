import { request } from './api'

export interface TimeMovement {
  id: string
  workerId: string
  worker: string
  date: string
  movementType: string
  movementLabel: string
  minutesFormatted: string
  rawMinutes: number
  balanceFormatted: string
  rawBalance: number
  description: string
}

export const timeControlService = {
  async getAll(filters: { trabajador_id?: string } = {}): Promise<TimeMovement[]> {
    try {
      const params = new URLSearchParams()
      if (filters.trabajador_id) params.append('trabajador_id', filters.trabajador_id)

      const res = await request<{ success: boolean; data: TimeMovement[] }>(`/time-control?${params.toString()}`)
      return res.data || []
    } catch {
      return [
        { id: '1', workerId: '1', worker: 'María Fernanda Torres', date: '12/01/2026', movementType: 'PENDIENTE', movementLabel: 'Tiempo pendiente', minutesFormatted: '-20 min', rawMinutes: -20, balanceFormatted: '-20 min', rawBalance: -20, description: 'Jornada incompleta' },
        { id: '2', workerId: '1', worker: 'María Fernanda Torres', date: '13/01/2026', movementType: 'RECUPERACION', movementLabel: 'Tiempo recuperado', minutesFormatted: '+30 min', rawMinutes: 30, balanceFormatted: '+10 min', rawBalance: 10, description: 'Recuperación autorizada' },
        { id: '3', workerId: '1', worker: 'María Fernanda Torres', date: '15/01/2026', movementType: 'HORA_EXTRA', movementLabel: 'Hora extra', minutesFormatted: '+50 min', rawMinutes: 50, balanceFormatted: '+60 min', rawBalance: 60, description: 'Apoyo operativo' }
      ]
    }
  },

  async register(data: { trabajador_id: number | string; fecha: string; tipo_movimiento: string; minutos: number; descripcion?: string }): Promise<any> {
    return await request('/time-control', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  }
}
