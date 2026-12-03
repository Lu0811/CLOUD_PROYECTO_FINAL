'use client'

import React, { useState } from 'react'
import { Eye, EyeOff, LogIn, Loader2, AlertCircle } from 'lucide-react'
import { authService, User } from '@/services/authService'
import { useToast } from '@/hooks/useToast'

interface LoginPageProps {
  onLoginSuccess: (user: User) => void
}

export function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const toast = useToast()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [keepSession, setKeepSession] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    if (!username.trim() || !password) {
      setErrorMsg('Por favor completa el usuario y la contraseña.')
      return
    }

    setLoading(true)
    try {
      const res = await authService.login(username.trim(), password)
      toast.success(`Bienvenido/a, ${res.user.nombre}`)
      onLoginSuccess(res.user)
    } catch (err: any) {
      const msg = err.message || 'Credenciales incorrectas. Verifica tu usuario y contraseña.'
      setErrorMsg(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: '#f0f4f8',
      padding: '24px',
      fontFamily: "'Inter', 'Arial', sans-serif"
    }}>
      <div style={{
        width: '100%',
        maxWidth: 400,
        display: 'flex',
        flexDirection: 'column',
        gap: 0
      }}>
        {/* Logo / Brand */}
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div style={{
            width: 60,
            height: 60,
            borderRadius: 18,
            background: '#102f50',
            color: '#60c8e9',
            display: 'grid',
            placeItems: 'center',
            margin: '0 auto 14px',
            boxShadow: '0 8px 24px rgba(16,47,80,0.25)'
          }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
            </svg>
          </div>
          <h1 style={{
            margin: 0,
            fontSize: 28,
            fontWeight: 900,
            letterSpacing: 2,
            color: '#102f50'
          }}>
            SISTEMA <span style={{ color: '#0ea5e9' }}>RRHH</span>
          </h1>
          <p style={{
            margin: '5px 0 0',
            color: '#64748b',
            fontSize: 13
          }}>
            Sistema de Recursos Humanos
          </p>
        </div>

        {/* Card de Login */}
        <div style={{
          background: '#ffffff',
          borderRadius: 16,
          padding: '32px 28px',
          boxShadow: '0 4px 24px rgba(16,47,80,0.10), 0 1px 4px rgba(0,0,0,0.06)',
          border: '1px solid #e2e8f0'
        }}>
          <div style={{ marginBottom: 24 }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#102f50' }}>
              Iniciar sesión
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#94a3b8' }}>
              Bienvenido
            </p>
          </div>

          {/* Error message */}
          {errorMsg && (
            <div style={{
              background: '#fef2f2',
              border: '1px solid #fecaca',
              borderRadius: 8,
              padding: '10px 12px',
              fontSize: 13,
              color: '#dc2626',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginBottom: 16
            }}>
              <AlertCircle style={{ width: 15, flexShrink: 0 }} />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {/* Campo Usuario */}
            <div>
              <label style={{
                display: 'block',
                fontSize: 12,
                fontWeight: 700,
                color: '#475569',
                marginBottom: 6,
                letterSpacing: 0.3
              }}>
                Usuario *
              </label>
              <input
                type="text"
                required
                autoCapitalize="none"
                autoComplete="username"
                placeholder="Ingresa tu usuario"
                value={username}
                onChange={e => setUsername(e.target.value)}
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  border: '1.5px solid #cbd5e1',
                  borderRadius: 8,
                  fontSize: 14,
                  color: '#102f50',
                  outline: 'none',
                  transition: 'border-color 0.15s',
                  boxSizing: 'border-box',
                  background: '#f8fafc'
                }}
                onFocus={e => (e.target.style.borderColor = '#0ea5e9')}
                onBlur={e => (e.target.style.borderColor = '#cbd5e1')}
              />
            </div>

            {/* Campo Contraseña */}
            <div>
              <label style={{
                display: 'block',
                fontSize: 12,
                fontWeight: 700,
                color: '#475569',
                marginBottom: 6,
                letterSpacing: 0.3
              }}>
                Contraseña *
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '11px 44px 11px 14px',
                    border: '1.5px solid #cbd5e1',
                    borderRadius: 8,
                    fontSize: 14,
                    color: '#102f50',
                    outline: 'none',
                    transition: 'border-color 0.15s',
                    boxSizing: 'border-box',
                    background: '#f8fafc'
                  }}
                  onFocus={e => (e.target.style.borderColor = '#0ea5e9')}
                  onBlur={e => (e.target.style.borderColor = '#cbd5e1')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: 'absolute',
                    right: 12,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#94a3b8',
                    padding: 2,
                    display: 'flex',
                    alignItems: 'center'
                  }}
                  tabIndex={-1}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPassword
                    ? <EyeOff style={{ width: 18, height: 18 }} />
                    : <Eye style={{ width: 18, height: 18 }} />
                  }
                </button>
              </div>
            </div>

            {/* Mantener sesión */}
            <label style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              fontSize: 13,
              color: '#475569',
              userSelect: 'none'
            }}>
              <input
                type="checkbox"
                checked={keepSession}
                onChange={e => setKeepSession(e.target.checked)}
                style={{
                  width: 16,
                  height: 16,
                  accentColor: '#102f50',
                  cursor: 'pointer'
                }}
              />
              Mantener sesión iniciada
            </label>

            {/* Botón Entrar */}
            <button
              type="submit"
              disabled={loading}
              style={{
                marginTop: 4,
                width: '100%',
                padding: '13px',
                background: loading ? '#94a3b8' : '#102f50',
                color: '#ffffff',
                border: 'none',
                borderRadius: 8,
                fontSize: 15,
                fontWeight: 700,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                transition: 'background 0.15s',
                boxShadow: loading ? 'none' : '0 4px 14px rgba(16,47,80,0.25)'
              }}
              onMouseEnter={e => { if (!loading) (e.currentTarget.style.background = '#1a3f6a') }}
              onMouseLeave={e => { if (!loading) (e.currentTarget.style.background = '#102f50') }}
            >
              {loading ? (
                <><Loader2 style={{ width: 18, animation: 'spin 1s linear infinite' }} /> Verificando...</>
              ) : (
                <><LogIn style={{ width: 18 }} /> Entrar</>
              )}
            </button>
          </form>
        </div>

        <p style={{ textAlign: 'center', marginTop: 20, fontSize: 12, color: '#94a3b8' }}>
          Acceso exclusivo para personal autorizado
        </p>
      </div>
    </div>
  )
}
