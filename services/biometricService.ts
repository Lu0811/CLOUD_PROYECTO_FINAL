import { request } from './api'

export interface BiometricSyncInfo {
  iniciada: string
  finalizada: string | null
  estado: 'OK' | 'ERROR'
  disparadaPor: string
  leidas: number
  nuevas: number
  asistencias: number
  desfaseSegundos: number | null
  mensaje: string | null
}

export interface BiometricStatus {
  configurado: boolean
  modoCloud?: boolean
  direccion: string | null
  sincronizacionMinutos: number
  fechaInicio: string | null
  ultima: BiometricSyncInfo | null
  ultimaExitosa: BiometricSyncInfo | null
  marcacionesTotales: number
  codigosDesconocidos: number
  observadas: number
  admsDevices?: AdmsDevice[]
}

export interface UnknownBiometricCode {
  codigo: string
  nombreEnReloj: string | null
  marcaciones: number
  primera: string
  ultima: string
  pareceDni: boolean
}

export interface ObservedPunch {
  id: number
  codigo: string
  fechaHora: string
  observacion: string
  trabajador: string | null
}

export interface BiometricSyncResult {
  leidas: number
  nuevas: number
  asistencias: number
  desfaseSegundos: number | null
}

/** Ficha del reloj conectado. Algunos modelos no informan todos los datos (null). */
export interface BiometricDevice {
  direccion: string
  nombre: string | null
  plataforma: string | null
  serie: string | null
  firmware: string | null
  mac: string | null
  fabricante: string | null
  usuarios: number | null
  marcaciones: number | null
  capacidadMarcaciones: number | null
  hora: string | null
}

export interface FoundDevice {
  ip: string
  port: number
  requiereClave: boolean
  /** Se pudo leer con las claves conocidas: se vincula sin pedir clave. */
  claveConocida: boolean
  modelo: string | null
  serie: string | null
  /** Es el reloj vinculado actualmente. */
  configurado: boolean
}

export interface AdmsDevice {
  id: number
  serie: string
  modelo: string | null
  firmware: string | null
  ip: string | null
  pushVersion: string | null
  ultimoContacto: string | null
  marcacionesRecibidas: number
  activo: boolean
  registradoAt: string
}

export const biometricService = {
  async getDevice(): Promise<BiometricDevice> {
    return (await request<{ data: BiometricDevice }>('/biometrico/dispositivo')).data
  },
  /** Busca relojes en la red local (tarda unos segundos). */
  /** Vincula un reloj encontrado (clave solo si el reloj la pide y no es la conocida). */
  async link(ip: string, port: number, clave?: string): Promise<BiometricDevice> {
    return (await request<{ data: BiometricDevice }>('/biometrico/vincular', { method: 'POST', body: JSON.stringify({ ip, port, clave }) })).data
  },
  async unlink(): Promise<void> {
    await request('/biometrico/vincular', { method: 'DELETE' })
  },
  async findDevices(): Promise<{ redes: string[]; relojes: FoundDevice[] }> {
    return (await request<{ data: { redes: string[]; relojes: FoundDevice[] } }>('/biometrico/buscar', { method: 'POST' })).data
  },
  async getStatus(): Promise<BiometricStatus> {
    return (await request<{ data: BiometricStatus }>('/biometrico/estado')).data
  },
  async sync(): Promise<BiometricSyncResult> {
    return (await request<{ data: BiometricSyncResult }>('/biometrico/sincronizar', { method: 'POST' })).data
  },
  async adjustTime(): Promise<{ horaAjustada: string }> {
    return (await request<{ data: { horaAjustada: string } }>('/biometrico/ajustar-hora', { method: 'POST' })).data
  },
  async getUnknownCodes(): Promise<UnknownBiometricCode[]> {
    return (await request<{ data: UnknownBiometricCode[] }>('/biometrico/codigos-desconocidos')).data
  },
  async getObserved(): Promise<ObservedPunch[]> {
    return (await request<{ data: ObservedPunch[] }>('/biometrico/observadas')).data
  },

  // --- Dispositivos ADMS (push cloud) ---
  async getAdmsDevices(): Promise<AdmsDevice[]> {
    return (await request<{ data: AdmsDevice[] }>('/biometrico/adms/dispositivos')).data
  },
  async toggleAdmsDevice(id: number, activo: boolean): Promise<void> {
    await request(`/biometrico/adms/dispositivos/${id}`, { method: 'PATCH', body: JSON.stringify({ activo }) })
  },
  async deleteAdmsDevice(id: number): Promise<void> {
    await request(`/biometrico/adms/dispositivos/${id}`, { method: 'DELETE' })
  }
}
