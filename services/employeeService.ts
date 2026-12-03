import { request } from './api'
import type { PayFrequency, Weekday } from './payrollService'

export interface RateGroupInput {
  dias: Weekday[]
  tarifa: number
}

export interface RateSchedule {
  fecha: string
  grupos: Array<RateGroupInput & { descripcion: string; desde: string }>
  diasSinTarifa: Weekday[]
  historial: Array<{ id: number; dias: Weekday[]; descripcion: string; tarifa: number; desde: string; hasta: string | null }>
}

export interface PayFrequencySegment {
  id: number
  frecuencia: PayFrequency
  fecha_inicio: string
  fecha_fin: string | null
  motivo: string | null
  creado_por: string
  created_at: string
}

export type Employee = EmployeeData

export interface DniLookupResult {
  dni: string
  /** true si RENIEC devolvió datos para autocompletar. */
  encontrado: boolean
  /** Trabajador que ya tiene ese DNI en el sistema (no se consulta RENIEC). */
  yaRegistrado: { id: string; nombre: string; estado: 'Activo' | 'Inactivo' } | null
  nombres: string
  apellidos: string
  direccion: string
}

export interface EmployeeData {
  id: string
  dni: string
  nombres: string
  apellidos: string
  name: string
  phone: string
  address?: string
  email?: string
  role: string
  joinDate: string
  leaveDate?: string
  modality: 'Sueldo fijo' | 'Pago por horas'
  paymentType: 'SUELDO_FIJO' | 'POR_HORAS'
  status: 'Activo' | 'Inactivo'
  salary?: number
  rate?: number
  rateMin?: number
  rateMax?: number
  payFrequency?: PayFrequency | null
  payFrequencyHistory?: PayFrequencySegment[]
  rateSchedule?: RateSchedule | null
  initials: string
  timeSummary?: {
    expected: string
    worked: string
    pending: string
    overtime: string
  }
  salaryHistory?: any[]
  rateHistory?: any[]
  schedules?: any[]
  recentAttendance?: any[]
  overtimeList?: any[]
  extraWorksList?: any[]
  discountsList?: any[]
  paymentsList?: any[]
  timeMovements?: any[]
  auditLogs?: any[]
}

export const employeeService = {
  async getAll(filters: { search?: string; status?: string } = {}): Promise<EmployeeData[]> {
    try {
      const params = new URLSearchParams()
      if (filters.search) params.append('search', filters.search)
      if (filters.status && filters.status !== 'Todos los estados') params.append('status', filters.status)

      const res = await request<{ success: boolean; data: EmployeeData[] }>(`/employees?${params.toString()}`)
      return res.data || []
    } catch {
      return []
    }
  },

  async getById(id: string): Promise<EmployeeData> {
    try {
      const res = await request<{ success: boolean; data: EmployeeData }>(`/employees/${id}`)
      return res.data
    } catch {
      throw new Error(`No se pudo obtener el trabajador ${id}`)
    }
  },

  /** Busca un DNI: avisa si ya está registrado o trae nombres y apellidos de RENIEC. */
  /** Horario fijo vigente (sueldo fijo). */
  async getWorkSchedule(id: string): Promise<{ desde: string | null; dias: Array<{ dia: string; entrada: string; salida: string }> }> {
    const res = await request<{ data: { desde: string | null; dias: Array<{ dia: string; entrada: string; salida: string }> } }>(`/employees/${id}/work-schedule`)
    return res.data
  },

  /** Cambia el horario fijo desde una fecha (el anterior se conserva hasta el día previo). */
  async saveWorkSchedule(id: string, data: { fecha_inicio: string; dias: Array<{ dia: string; entrada: string; salida: string }> }): Promise<void> {
    await request(`/employees/${id}/work-schedule`, { method: 'PUT', body: JSON.stringify(data) })
  },

  /** Cargos guardados (para elegir o escribir uno nuevo). */
  async getCargos(): Promise<Array<{ id: number; nombre: string }>> {
    const res = await request<{ data: Array<{ id: number; nombre: string }> }>('/cargos')
    return res.data || []
  },

  /** Agrega un cargo nuevo. Si ya existe, el servidor responde 409 (CATALOG_DUPLICATE). */
  async createCargo(nombre: string): Promise<{ id: number; nombre: string }> {
    const res = await request<{ data: { id: number; nombre: string } }>('/cargos', { method: 'POST', body: JSON.stringify({ nombre }) })
    return res.data
  },

  async lookupDni(dni: string): Promise<DniLookupResult> {
    const res = await request<{ success: boolean; data: DniLookupResult }>(`/dni/${encodeURIComponent(dni)}`)
    return res.data
  },

  async create(data: any): Promise<EmployeeData> {
    const res = await request<{ success: boolean; message: string; data: EmployeeData }>('/employees', {
      method: 'POST',
      body: JSON.stringify(data)
    })
    return res.data
  },

  async update(id: string, data: any): Promise<EmployeeData> {
    const res = await request<{ success: boolean; message: string; data: EmployeeData }>(`/employees/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    })
    return res.data
  },

  async setStatus(id: string, estado: 'Activo' | 'Inactivo'): Promise<EmployeeData> {
    const res = await request<{ success: boolean; message: string; data: EmployeeData }>(`/employees/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ estado })
    })
    return res.data
  },

  async delete(id: string): Promise<void> {
    await request<{ success: boolean; message: string }>(`/employees/${id}`, {
      method: 'DELETE'
    })
  },

  async updateSalary(id: string, data: { sueldo: number; fecha_inicio?: string; motivo?: string }): Promise<EmployeeData> {
    const res = await request<{ success: boolean; message: string; data: EmployeeData }>(`/employees/${id}/salary`, {
      method: 'POST',
      body: JSON.stringify(data)
    })
    return res.data
  },

  async getRateSchedule(id: string, fecha?: string): Promise<RateSchedule> {
    const res = await request<{ data: RateSchedule }>(`/employees/${id}/rate-schedule${fecha ? `?fecha=${fecha}` : ''}`)
    return res.data
  },

  /** Reemplaza las tarifas por día desde una fecha (el historial se conserva). */
  async saveRateSchedule(id: string, data: { fecha_inicio: string; grupos: RateGroupInput[] }): Promise<RateSchedule> {
    const res = await request<{ data: RateSchedule }>(`/employees/${id}/rate-schedule`, {
      method: 'PUT',
      body: JSON.stringify(data)
    })
    return res.data
  },

  async getPayFrequency(id: string): Promise<PayFrequencySegment[]> {
    const res = await request<{ data: PayFrequencySegment[] }>(`/employees/${id}/pay-frequency`)
    return res.data
  },

  /** Cambia la frecuencia de pago desde una fecha (posterior al último período pagado). */
  async changePayFrequency(id: string, data: { frecuencia: PayFrequency; fecha_inicio: string; motivo?: string }): Promise<PayFrequencySegment[]> {
    const res = await request<{ data: PayFrequencySegment[] }>(`/employees/${id}/pay-frequency`, {
      method: 'POST',
      body: JSON.stringify(data)
    })
    return res.data
  }
}
