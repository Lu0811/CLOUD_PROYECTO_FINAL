import { request } from './api'

export interface CalendarEvent {
  id: string
  name: string
  startDate: string
  endDate: string
  type: string
  rateModification?: string
  value?: number
  status: string
}

export const calendarService = {
  async getAll(): Promise<CalendarEvent[]> {
    try {
      const res = await request<{ success: boolean; data: CalendarEvent[] }>('/calendar')
      return res.data || []
    } catch {
      return [
        { id: '1', name: 'Año Nuevo', startDate: '01/01/2026', endDate: '01/01/2026', type: 'FERIADO', status: 'Activo' },
        { id: '2', name: 'Campaña de Verano', startDate: '15/01/2026', endDate: '28/02/2026', type: 'CAMPANA', status: 'Activo' },
        { id: '3', name: 'Semana Santa', startDate: '02/04/2026', endDate: '03/04/2026', type: 'FERIADO', status: 'Activo' }
      ]
    }
  },

  async create(data: { nombre: string; fecha_inicio: string; fecha_fin: string; tipo: string; tipo_modificacion_tarifa?: string; valor?: number }): Promise<any> {
    return await request('/calendar', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  }
}
