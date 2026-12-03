import { request } from './api'

export interface AttendanceRecord {
  id: string
  employeeId: string
  dni?: string
  employee: string
  date: string
  rawDate?: string
  entry: string
  exit: string
  hours: string
  minutes?: number
  decimalHours?: number
  status: string
  observation?: string
  /** BIOMETRICO (reloj), IMPORTACION (Excel) o MANUAL. */
  origin?: 'BIOMETRICO' | 'IMPORTACION' | 'MANUAL'
  /** Está en un período pagado: no se puede corregir ni eliminar. */
  locked?: boolean
}

export interface TimesheetDay {
  id: number | string
  fecha: string
  fechaDisplay: string
  dayName: string
  hora_entrada: string
  hora_salida: string
  minutos_trabajados: number
  total_hora_dia: string
  /** null = el día no tiene tarifa configurada (no se puede pagar). */
  tarifa_por_hora?: number | null
  pago_dia?: number | null
  sin_tarifa?: boolean
  /** true = el día pertenece a un período ya pagado. */
  locked?: boolean
  observacion?: string
  estado?: string
  /** Sueldo fijo: día de trabajo sin marcación (fila generada, no es una asistencia). */
  falta?: boolean
  /** Sueldo fijo: diferencia con el horario (− debe, + de más). Solo informativo. */
  tiempo?: { minutos: number; tipo: 'FALTA' | 'DEBE' | 'EXTRA' | 'DESCANSO' | 'SIN_SALIDA'; detalle: string } | null
  llegada_tarde?: boolean
  salida_temprano?: boolean
}

/** Resumen del saldo de tiempo del mes (solo sueldo fijo con horario). */
export interface TimeBalance {
  saldo: number
  acumulado?: number
  tardanzas: { dias: number; minutos: number }
  salidas: { dias: number; minutos: number }
  faltas: { dias: number; minutos: number }
  extra: { dias: number; minutos: number }
  sinSalida: number
}

export interface TimesheetWeek {
  weekKey: string
  weekNumber: number
  weekLabel: string
  days: TimesheetDay[]
  totalMinutos: number
  total_hora_semana: string
  totalHorasDecimal: number
  pago_semana?: number
  tiempo_semana?: number | null
}

export interface TimesheetMonth {
  mes: number
  mesNombre: string
  anio: number
  weeks: TimesheetWeek[]
  totalMinutos: number
  total_hora_mes: string
  totalHorasDecimal: number
  tarifa_por_hora: number | null
  sueldo_fijo: number | null
  tipo_pago: 'SUELDO_FIJO' | 'POR_HORAS'
  pago_total_mes: number
  isPaid?: boolean
  isLocked?: boolean
  isPartiallyPaid?: boolean
  diasSinTarifa?: number
  sinSueldo?: boolean
  marcaciones?: number
  tiempo?: TimeBalance | null
}

export interface TimesheetData {
  worker: {
    id: string
    dni: string
    name: string
    cargo: string
    tipo_pago: 'SUELDO_FIJO' | 'POR_HORAS'
    rate: number | null
    salary: number | null
    tieneHorario?: boolean
  }
  filterMes: string | number | null
  filterAnio: number
  months: TimesheetMonth[]
  summary: {
    totalMinutos: number
    totalHorasString: string
    totalHorasDecimal: number
    totalPago: number
  }
}

/** Fila que el servidor no pudo guardar (se cruza con otra asistencia, período pagado, etc.). */
export interface BulkImportError {
  fila: number
  dni: string
  fecha?: string | null
  hora_entrada?: string | null
  hora_salida?: string | null
  error: string
  code?: string
}

export interface BulkImportResult {
  success: boolean
  totalReceived: number
  imported: number
  failed: number
  errors: BulkImportError[]
}

export const attendanceService = {
  async getAll(filters: { trabajador_id?: string; fecha?: string; mes?: number; anio?: number } = {}): Promise<AttendanceRecord[]> {
    try {
      const params = new URLSearchParams()
      if (filters.trabajador_id) params.append('trabajador_id', filters.trabajador_id)
      if (filters.fecha) params.append('fecha', filters.fecha)
      if (filters.mes) params.append('mes', String(filters.mes))
      if (filters.anio) params.append('anio', String(filters.anio))

      const res = await request<{ success: boolean; data: AttendanceRecord[] }>(`/attendance?${params.toString()}`)
      return res.data || []
    } catch {
      return []
    }
  },

  /** Corrige una asistencia (motivo obligatorio: queda en la auditoría). */
  async update(id: string, data: { fecha?: string; hora_entrada?: string; hora_salida?: string | null; observacion?: string; motivo: string }): Promise<any> {
    return await request(`/attendance/${id}`, { method: 'PUT', body: JSON.stringify(data) })
  },

  /** Elimina una asistencia registrada por error (motivo obligatorio). */
  async remove(id: string, motivo: string): Promise<any> {
    return await request(`/attendance/${id}`, { method: 'DELETE', body: JSON.stringify({ motivo }) })
  },

  async register(data: { trabajador_id: number | string; fecha: string; hora_entrada: string; hora_salida?: string; observacion?: string }): Promise<any> {
    return await request('/attendance', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  },

  async getSummary(mes: number = 1, anio: number = 2026, trabajador_id?: string): Promise<{ totalMinutos: number; totalHorasString: string; horaDecimal: number; totalDias: number }> {
    try {
      const params = new URLSearchParams({ mes: String(mes), anio: String(anio) })
      if (trabajador_id) params.append('trabajador_id', trabajador_id)

      const res = await request<{ success: boolean; data: any }>(`/attendance/summary?${params.toString()}`)
      return res.data
    } catch {
      return { totalMinutos: 0, totalHorasString: '0:00', horaDecimal: 0, totalDias: 0 }
    }
  },

  async getTimesheet(trabajador_id: string | number, mes?: string | number | null, anio: number = 2026): Promise<TimesheetData> {
    const params = new URLSearchParams({ trabajador_id: String(trabajador_id), anio: String(anio) })
    if (mes && mes !== 'ALL' && mes !== 'all') params.append('mes', String(mes))

    const res = await request<{ success: boolean; data: TimesheetData }>(`/attendance/timesheet?${params.toString()}`)
    return res.data
  },

  async bulkImport(records: Array<{ fila?: number; dni: string; fecha: string; hora_entrada: string; hora_salida?: string; observacion?: string }>): Promise<BulkImportResult> {
    return await request('/attendance/bulk-import', {
      method: 'POST',
      body: JSON.stringify({ records })
    })
  },

  async updateDayRate(dayId: string | number, tarifa: number): Promise<any> {
    return await request(`/attendance/${dayId}/rate`, {
      method: 'PATCH',
      body: JSON.stringify({ tarifa })
    })
  }
}
