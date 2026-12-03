import { useSyncExternalStore } from 'react'
import { request } from './api'

// Datos de la empresa para el encabezado de boletas, constancias y recibos.
// Se cargan una vez al entrar y quedan en memoria: los reportes se arman al
// momento de imprimir y no pueden esperar a la red.

export interface CompanyInfo {
  razonSocial: string
  nombreComercial: string
  ruc: string
  direccion: string
  telefono: string
  actualizadoPor?: string | null
  actualizadoAt?: string | null
}

const DEFAULT: CompanyInfo = { razonSocial: 'MI EMPRESA', nombreComercial: 'MI EMPRESA', ruc: '', direccion: '', telefono: '' }

let current: CompanyInfo = DEFAULT
const listeners = new Set<() => void>()
const setCurrent = (c: CompanyInfo) => { current = c; listeners.forEach(l => l()) }

export const companyService = {
  /** Lo último cargado (o el valor inicial si aún no se cargó). */
  current: () => current,

  async load(): Promise<CompanyInfo> {
    try {
      const res = await request<{ data: CompanyInfo }>('/empresa')
      setCurrent(res.data)
    } catch { /* sin conexión: se queda con lo último conocido */ }
    return current
  },

  async update(data: Omit<CompanyInfo, 'actualizadoPor' | 'actualizadoAt'>): Promise<CompanyInfo> {
    const res = await request<{ data: CompanyInfo }>('/empresa', { method: 'PUT', body: JSON.stringify(data) })
    setCurrent(res.data)
    return res.data
  }
}

/** Para mostrar los datos en pantalla y que se actualicen al guardarlos. */
export function useCompany(): CompanyInfo {
  return useSyncExternalStore(
    l => { listeners.add(l); return () => { listeners.delete(l) } },
    () => current,
    () => DEFAULT
  )
}

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!))

/** Nombre grande del encabezado: el comercial si hay, si no la razón social. */
export const companyBrand = (c: CompanyInfo = current) => c.nombreComercial || c.razonSocial

/** Líneas de la cabecera de los tickets (marca, razón social, RUC, dirección, teléfono). */
export function companyTicketHeaderHtml(c: CompanyInfo = current): string {
  const brand = companyBrand(c)
  const lines = [`<div class="ticket-brand">${esc(brand.toUpperCase())}</div>`]
  if (c.razonSocial && c.razonSocial.toUpperCase() !== brand.toUpperCase()) lines.push(`<div class="ticket-sub">${esc(c.razonSocial)}</div>`)
  if (c.ruc) lines.push(`<div class="ticket-sub">R.U.C. ${esc(c.ruc)}</div>`)
  if (c.direccion) lines.push(`<div class="ticket-sub">${esc(c.direccion)}</div>`)
  if (c.telefono) lines.push(`<div class="ticket-sub">Tel: ${esc(c.telefono)}</div>`)
  return lines.join('\n        ')
}

/** Datos en una línea para documentos A4: "R.U.C. … • Dirección • Tel: …" (escapado). */
export function companyDetailsHtml(c: CompanyInfo = current): string {
  return [c.ruc && `<strong>R.U.C. ${esc(c.ruc)}</strong>`, c.direccion && esc(c.direccion), c.telefono && `Tel: ${esc(c.telefono)}`]
    .filter(Boolean).join(' &bull; ')
}

export const escapeCompany = esc
