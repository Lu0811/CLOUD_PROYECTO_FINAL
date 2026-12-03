// Por defecto, ruta relativa: Next.js reenvía /api al backend (ver next.config.mjs).
const API_URL = process.env.NEXT_PUBLIC_API_URL || '/api'

export const UNAUTHORIZED_EVENT = 'rrhh:unauthorized'

/** Error de API con el código HTTP y el código de negocio devuelto por el backend. */
export class ApiError extends Error {
  status: number
  code?: string
  details?: unknown

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

async function send<T>(endpoint: string, options: RequestInit, extraHeaders: Record<string, string>): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
    ...extraHeaders
  }

  let res: Response
  try {
    res = await fetch(`${API_URL}${endpoint}`, { ...options, headers })
  } catch {
    throw new ApiError('No se pudo conectar con el servidor. Verifica tu conexión.', 0, 'NETWORK_ERROR')
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(data.message || `Error del servidor (${res.status})`, res.status, data.code, data.details)
  }
  return data
}

/** Peticiones del personal autenticado (Administrador / RRHH). */
export async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? sessionStorage.getItem('rrhh_token') : null
  try {
    return await send<T>(endpoint, options, token ? { Authorization: `Bearer ${token}` } : {})
  } catch (error) {
    // Sesión vencida, revocada o usuario desactivado: avisar a la app para cerrar sesión.
    if (error instanceof ApiError && error.status === 401 && token && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT, { detail: error.message }))
    }
    throw error
  }
}
