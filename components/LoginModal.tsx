'use client'

import React, { useState } from 'react'
import { X, Lock, Mail, Loader2, Sparkles, ShieldCheck } from 'lucide-react'
import { authService, User } from '@/services/authService'
import { useToast } from '@/hooks/useToast'

interface LoginModalProps {
  isOpen: boolean
  onClose: () => void
  onLoginSuccess: (user: User) => void
}

export function LoginModal({ isOpen, onClose, onLoginSuccess }: LoginModalProps) {
  const toast = useToast()
  const [loading, setLoading] = useState(false)
  const [email, setEmail] = useState('rrhh@empresa.local')
  const [password, setPassword] = useState('rrhh123')

  if (!isOpen) return null

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const res = await authService.login(email, password)
      toast.success(`Bienvenido/a, ${res.user.nombre}`)
      onLoginSuccess(res.user)
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'No fue posible iniciar sesión. Verifica credenciales.')
    } finally {
      setLoading(false)
    }
  }

  const setCredentials = (userEmail: string, userPass: string) => {
    setEmail(userEmail)
    setPassword(userPass)
  }

  return (
    <div className="modal-overlay">
      <div className="modal-dialog" style={{ maxWidth: 440 }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="brand-mark" style={{ width: 28, height: 28, borderRadius: 8 }}>
              <Sparkles style={{ width: 16 }} />
            </div>
            <h3 style={{ margin: 0, fontSize: 16, color: 'var(--navy)' }}>Iniciar sesión</h3>
          </div>
          <button className="modal-close" onClick={onClose}><X /></button>
        </div>
        <form onSubmit={handleLogin}>
          <div className="modal-body">
            <div style={{ background: 'var(--sky-soft)', padding: 12, borderRadius: 8, fontSize: 11, color: '#144c66', border: '1px solid #d0edf6' }}>
              <strong>Credenciales de prueba y simulación:</strong>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 6 }}>
                <button 
                  type="button" 
                  onClick={() => setCredentials('admin@empresa.local', 'admin123')}
                  style={{ background: '#fff', border: '1px solid var(--line)', padding: '5px 8px', borderRadius: 4, fontSize: 10, cursor: 'pointer', textAlign: 'center' }}
                >
                  👑 Admin: admin@empresa.local
                </button>
                <button 
                  type="button" 
                  onClick={() => setCredentials('rrhh@empresa.local', 'rrhh123')}
                  style={{ background: '#fff', border: '1px solid var(--line)', padding: '5px 8px', borderRadius: 4, fontSize: 10, cursor: 'pointer', textAlign: 'center' }}
                >
                  👤 RRHH: rrhh@empresa.local
                </button>
                <button 
                  type="button" 
                  onClick={() => setCredentials('maria@empresa.local', 'maria123')}
                  style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '5px 8px', borderRadius: 4, fontSize: 10, cursor: 'pointer', fontWeight: 700, color: '#166534', textAlign: 'center' }}
                >
                  💼 Sueldo Fijo: María Torres
                </button>
                <button 
                  type="button" 
                  onClick={() => setCredentials('lucia@empresa.local', 'lucia123')}
                  style={{ background: '#f0f9ff', border: '1px solid #bae6fd', padding: '5px 8px', borderRadius: 4, fontSize: 10, cursor: 'pointer', fontWeight: 700, color: '#0369a1', textAlign: 'center' }}
                >
                  ⏱️ Por Horas: Lucy Rojas
                </button>
              </div>
            </div>

            <div className="form-group">
              <label>Correo electrónico</label>
              <div style={{ display: 'flex', alignItems: 'center', border: '1px solid var(--line)', borderRadius: 8, padding: '0 10px', background: '#fff' }}>
                <Mail style={{ width: 15, color: 'var(--muted)', marginRight: 8 }} />
                <input 
                  type="email" 
                  required 
                  style={{ border: 'none', padding: '10px 0', outline: 'none' }}
                  value={email} 
                  onChange={e => setEmail(e.target.value)} 
                />
              </div>
            </div>

            <div className="form-group">
              <label>Contraseña</label>
              <div style={{ display: 'flex', alignItems: 'center', border: '1px solid var(--line)', borderRadius: 8, padding: '0 10px', background: '#fff' }}>
                <Lock style={{ width: 15, color: 'var(--muted)', marginRight: 8 }} />
                <input 
                  type="password" 
                  required 
                  style={{ border: 'none', padding: '10px 0', outline: 'none' }}
                  value={password} 
                  onChange={e => setPassword(e.target.value)} 
                />
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="outline-btn" onClick={onClose} disabled={loading}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={loading}>
              {loading ? <Loader2 className="spinner-icon" /> : <ShieldCheck />} Iniciar sesión
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
