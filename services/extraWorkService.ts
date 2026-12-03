import { request } from './api'

export interface ExtraWorkItem {
  id: string
  workerId: string
  date: string
  worker: string
  work: string
  price: string
  rawPrice?: number
  status: string
  observation?: string
}

export const extraWorkService = {
  async getAll(filters: { trabajador_id?: string; mes?: number | string; anio?: number } = {}): Promise<ExtraWorkItem[]> {
    try {
      const params = new URLSearchParams()
      if (filters.trabajador_id) params.append('trabajador_id', filters.trabajador_id)
      if (filters.mes && filters.mes !== 'ALL' && filters.mes !== 0 && filters.mes !== '0') {
        params.append('mes', String(filters.mes))
      }
      if (filters.anio) params.append('anio', String(filters.anio))

      const res = await request<{ success: boolean; data: ExtraWorkItem[] }>(`/extra-works?${params.toString()}`)
      return res.data || []
    } catch {
      return []
    }
  },

  async getCatalog(): Promise<any[]> {
    try {
      const res = await request<{ success: boolean; data: any[] }>('/extra-works/catalog')
      return res.data || []
    } catch {
      return []
    }
  },

  /** Agrega un concepto nuevo al catálogo. Si ya existe, el servidor responde 409 (CATALOG_DUPLICATE). */
  async createCatalogItem(data: { nombre: string; precio: number }): Promise<{ id: number; nombre: string; precio_actual: number }> {
    const res = await request<{ success: boolean; data: { id: number; nombre: string; precio_actual: number } }>('/extra-works/catalog', {
      method: 'POST',
      body: JSON.stringify(data)
    })
    return res.data
  },

  async register(data: { trabajador_id: number | string; trabajo_id: number | string; fecha: string; observacion?: string; precio_aplicado?: number }): Promise<any> {
    return await request('/extra-works', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  },

  async updateStatus(id: string, estado: string): Promise<any> {
    return await request(`/extra-works/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ estado })
    })
  }
}
