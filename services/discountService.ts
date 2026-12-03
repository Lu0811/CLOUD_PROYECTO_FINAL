import { request } from './api'

export interface DiscountItem {
  id: string
  workerId: string
  worker: string
  concept: string
  amount: string
  rawAmount?: number
  amortized?: string
  rawAmortized?: number
  pendingBalance?: string
  rawPendingBalance?: number
  date: string
  status: string
  observation?: string
}

export const discountService = {
  async getAll(filters: { trabajador_id?: string; mes?: number; anio?: number } = {}): Promise<DiscountItem[]> {
    try {
      const params = new URLSearchParams()
      if (filters.trabajador_id) params.append('trabajador_id', filters.trabajador_id)
      if (filters.mes) params.append('mes', String(filters.mes))
      if (filters.anio) params.append('anio', String(filters.anio))

      const res = await request<{ success: boolean; data: DiscountItem[] }>(`/discounts?${params.toString()}`)
      return res.data || []
    } catch {
      return []
    }
  },

  /** Conceptos de descuento guardados (para elegir o escribir uno nuevo). */
  async getCatalog(): Promise<Array<{ id: number; nombre: string }>> {
    const res = await request<{ success: boolean; data: Array<{ id: number; nombre: string }> }>('/discounts/catalog')
    return res.data || []
  },

  /** Agrega un concepto nuevo. Si ya existe, el servidor responde 409 (CATALOG_DUPLICATE). */
  async createCatalogItem(nombre: string): Promise<{ id: number; nombre: string }> {
    const res = await request<{ success: boolean; data: { id: number; nombre: string } }>('/discounts/catalog', {
      method: 'POST',
      body: JSON.stringify({ nombre })
    })
    return res.data
  },

  async register(data: { trabajador_id: number | string; concepto: string; monto: number; fecha: string; observacion?: string }): Promise<any> {
    return await request('/discounts', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  },

  async amortize(id: string, monto: number): Promise<any> {
    return await request(`/discounts/${id}/amortize`, {
      method: 'PATCH',
      body: JSON.stringify({ monto })
    })
  },

  async updateStatus(id: string, estado: string): Promise<any> {
    return await request(`/discounts/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ estado })
    })
  }
}
