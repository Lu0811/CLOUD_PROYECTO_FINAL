import { request } from './api'

export interface SummaryPerson {
  id: string
  nombre: string
  detalle: string
}

export interface SummaryCard {
  key: string
  label: string
  value: string | number
  tone: 'good' | 'warn' | 'info' | 'neutral'
  hint: string
  people: SummaryPerson[]
}

export interface SectionSummaryData {
  seccion: string
  fecha: string
  tarjetas: SummaryCard[]
  reloj: { estado: 'OK' | 'ERROR' | 'SIN_SINCRONIZAR'; haceMinutos?: number; mensaje?: string | null } | null
}

export const summaryService = {
  async get(section: string): Promise<SectionSummaryData> {
    return (await request<{ data: SectionSummaryData }>(`/resumen/${encodeURIComponent(section)}`)).data
  }
}
