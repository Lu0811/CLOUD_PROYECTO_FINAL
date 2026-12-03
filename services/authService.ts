import { request } from './api'

export interface User {
  id: number
  nombre: string
  email: string
  usuario?: string
  rol: 'Administrador' | 'RRHH'
  avatar?: string
  initials?: string
  username?: string
  /** Entró con una contraseña temporal: debe cambiarla antes de usar el sistema. */
  mustChangePassword?: boolean
}

/** Usuario del sistema (Administración → Usuarios). */
export interface SystemUser {
  id: string
  nombre: string
  username: string
  email: string | null
  rol: 'Administrador' | 'RRHH'
  estado: 'Activo' | 'Inactivo'
  debeCambiarClave: boolean
  trabajadorId: string | null
  trabajador: string | null
  creado: string
}

export interface LoginResponse {
  success: boolean
  token: string
  user: User
  message?: string
}

export const authService = {
  async login(usernameOrEmail: string, password: string): Promise<LoginResponse> {
    const res = await request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ 
        username: usernameOrEmail, 
        email: usernameOrEmail, 
        password 
      })
    })

    if (res.token && typeof window !== 'undefined') {
      sessionStorage.setItem('rrhh_token', res.token)
      sessionStorage.setItem('rrhh_user', JSON.stringify(res.user))
      // Limpiar almacenamiento persistente previo para que cada nueva sesión exija login
      localStorage.removeItem('rrhh_token')
      localStorage.removeItem('rrhh_user')
    }

    return res
  },

  async getMe(): Promise<{ success: boolean; user: User }> {
    return await request<{ success: boolean; user: User }>('/auth/me')
  },

  async updateProfile(data: { 
    nombre?: string
    password?: string
    currentPassword?: string
    avatar?: string 
  }): Promise<{ success: boolean; user: User; message: string }> {
    const res = await request<{ success: boolean; user: User; message: string }>('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data)
    })
    if (res.user && typeof window !== 'undefined') {
      sessionStorage.setItem('rrhh_user', JSON.stringify(res.user))
    }
    return res
  },

  async getUsers(): Promise<{ success: boolean; data: any[] }> {
    return await request<{ success: boolean; data: any[] }>('/auth/users')
  },

  async listUsers(): Promise<SystemUser[]> {
    const res = await request<{ data: SystemUser[] }>('/auth/users')
    return res.data || []
  },

  /** Crea el usuario; el servidor devuelve la contraseña temporal una sola vez. */
  async createUser(data: { nombre: string; username: string; rol: string; password: string; debe_cambiar_clave?: boolean }): Promise<{ data: { id: string; nombre: string; username: string; rol: string } }> {
    return await request('/auth/users', {
      method: 'POST',
      body: JSON.stringify(data)
    })
  },

  /** Edita nombre, usuario, rol y, si se envía, la contraseña. */
  async updateUser(id: string, data: { nombre?: string; username?: string; rol?: string; password?: string; debe_cambiar_clave?: boolean }): Promise<void> {
    await request(`/auth/users/${id}`, { method: 'PUT', body: JSON.stringify(data) })
  },

  /** Elimina un usuario definitivamente (el historial conserva su nombre). */
  async deleteUser(id: string): Promise<void> {
    await request(`/auth/users/${id}`, { method: 'DELETE' })
  },

  async setUserStatus(id: string, estado: 'Activo' | 'Inactivo'): Promise<void> {
    await request(`/auth/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ estado }) })
  },

  async setUserRole(id: string, rol: string): Promise<void> {
    await request(`/auth/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ rol }) })
  },

  async resetUserPassword(id: string): Promise<{ temporaryPassword: string }> {
    const res = await request<{ data: { temporaryPassword: string } }>(`/auth/users/${id}/reset-password`, { method: 'POST' })
    return res.data
  },

  logout(): void {
    if (typeof window !== 'undefined') {
      sessionStorage.removeItem('rrhh_token')
      sessionStorage.removeItem('rrhh_user')
      localStorage.removeItem('rrhh_token')
      localStorage.removeItem('rrhh_user')
    }
  },

  getStoredUser(): User | null {
    if (typeof window === 'undefined') return null
    try {
      // Solo recuperar si existe una sesión activa en la pestaña actual (sessionStorage)
      const stored = sessionStorage.getItem('rrhh_user')
      return stored ? JSON.parse(stored) : null
    } catch {
      return null
    }
  }
}
