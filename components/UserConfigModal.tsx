'use client'

import React, { useState, useEffect } from 'react'
import {
  X,
  User as UserIcon,
  Settings,
  Lock,
  Save,
  Loader2,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle
} from 'lucide-react'
import { authService, User } from '@/services/authService'
import { useToast } from '@/hooks/useToast'
import { AVATAR_OPTIONS, getAvatarUrl } from '@/lib/avatars'

interface UserConfigModalProps {
  isOpen: boolean
  user: User | null
  onClose: () => void
  onUpdateUser: (updatedUser: User) => void
}

export function UserConfigModal({
  isOpen,
  user,
  onClose,
  onUpdateUser
}: UserConfigModalProps) {
  const toast = useToast()
  const [nombre, setNombre] = useState('')
  const [selectedAvatar, setSelectedAvatar] = useState(AVATAR_OPTIONS[0].id)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showCurrentPass, setShowCurrentPass] = useState(false)
  const [showNewPass, setShowNewPass] = useState(false)
  const [showConfirmPass, setShowConfirmPass] = useState(false)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (user) {
      setNombre(user.nombre || '')
      setSelectedAvatar(user.avatar || AVATAR_OPTIONS[0].id)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setErrorMsg(null)
    }
  }, [user, isOpen])

  if (!isOpen || !user) return null

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)

    if (!nombre.trim()) {
      toast.warning('El nombre es requerido')
      return
    }

    if (newPassword) {
      if (!currentPassword) {
        setErrorMsg('Debes ingresar tu contraseña actual para cambiar la clave.')
        return
      }
      if (newPassword.length < 8) {
        setErrorMsg('La nueva contraseña debe tener al menos 8 caracteres.')
        return
      }
      if (newPassword !== confirmPassword) {
        setErrorMsg('Las contraseñas no coinciden.')
        return
      }
    }

    setLoading(true)
    try {
      const payload: {
        nombre: string
        avatar: string
        password?: string
        currentPassword?: string
      } = {
        nombre: nombre.trim(),
        avatar: selectedAvatar
      }

      if (newPassword) {
        payload.password = newPassword
        payload.currentPassword = currentPassword
      }

      const res = await authService.updateProfile(payload)
      const updatedUser = res.user || {
        ...user,
        nombre: nombre.trim(),
        avatar: selectedAvatar
      }

      sessionStorage.setItem('rrhh_user', JSON.stringify(updatedUser))
      onUpdateUser(updatedUser)
      toast.success('Configuración guardada exitosamente')
      onClose()
    } catch (err: any) {
      const msg = err.message || 'Error al guardar configuración'
      setErrorMsg(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  const usernameDisplay = user.usuario || (user.rol === 'Administrador' ? 'ADMIN' : 'RRHH')

  return (
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 9999 }}>
      <div
        className="modal-dialog"
        style={{ maxWidth: 560, borderRadius: 16, overflow: 'hidden' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ padding: '18px 24px', borderBottom: '1px solid #e2e8f0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: '#eef2ff',
                color: '#6366f1',
                display: 'grid',
                placeItems: 'center'
              }}
            >
              <Settings style={{ width: 18, height: 18 }} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, color: 'var(--navy, #102f50)', fontWeight: 800 }}>
                Configuración de Cuenta
              </h3>
              <p style={{ margin: 0, fontSize: 11, color: '#64748b' }}>
                Solo Administrador y RRHH • Acceso administrativo
              </p>
            </div>
          </div>
          <button className="modal-close" onClick={onClose}><X /></button>
        </div>

        <form onSubmit={handleSave}>
          <div className="modal-body" style={{ gap: 18, padding: '20px 24px', maxHeight: '78vh', overflowY: 'auto' }}>
            {errorMsg && (
              <div style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 8,
                padding: '10px 12px',
                fontSize: 12,
                color: '#b91c1c',
                display: 'flex',
                alignItems: 'center',
                gap: 8
              }}>
                <AlertCircle style={{ width: 16, flexShrink: 0 }} />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* SECCIÓN 1: PERFIL */}
            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: '14px 16px'
            }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy, #102f50)', marginBottom: 2 }}>
                Mi perfil
              </div>
              <div style={{ fontSize: 11, color: '#64748b', marginBottom: 12 }}>
                Información de acceso y nombre en la aplicación.
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                    Usuario
                  </label>
                  <input
                    type="text"
                    disabled
                    value={usernameDisplay}
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                      background: '#e2e8f0',
                      color: '#1e293b',
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: 'not-allowed'
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                    Nombre *
                  </label>
                  <input
                    type="text"
                    required
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    placeholder="Administrador"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      color: '#0f172a',
                      fontSize: 13
                    }}
                  />
                </div>
              </div>
            </div>

            {/* SECCIÓN 2: AVATAR */}
            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: '14px 16px'
            }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy, #102f50)', marginBottom: 2 }}>
                Avatar
              </div>
              <div style={{ fontSize: 11, color: '#64748b', marginBottom: 12 }}>
                Elige la imagen que te representa en la aplicación.
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 12 }}>
                <div style={{
                  width: 48,
                  height: 48,
                  borderRadius: '50%',
                  overflow: 'hidden',
                  border: '2px solid #fff',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.12)',
                  flexShrink: 0
                }}>
                  <img
                    src={getAvatarUrl(selectedAvatar)}
                    alt="Vista previa"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <select
                    value={selectedAvatar}
                    onChange={(e) => setSelectedAvatar(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                      background: '#fff',
                      fontSize: 12,
                      fontWeight: 500
                    }}
                  >
                    {AVATAR_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Galería rápida */}
              <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
                {AVATAR_OPTIONS.map((opt) => {
                  const isSelected = selectedAvatar === opt.id
                  return (
                    <button
                      type="button"
                      key={opt.id}
                      onClick={() => setSelectedAvatar(opt.id)}
                      style={{
                        border: isSelected ? '2px solid #6366f1' : '1px solid #cbd5e1',
                        borderRadius: '50%',
                        padding: 1,
                        background: '#fff',
                        cursor: 'pointer',
                        transform: isSelected ? 'scale(1.08)' : 'scale(1)',
                        transition: 'transform 0.15s ease'
                      }}
                    >
                      <img
                        src={opt.svgContent}
                        alt={opt.label}
                        style={{ width: 28, height: 28, borderRadius: '50%', display: 'block' }}
                      />
                    </button>
                  )
                })}
              </div>
            </div>

            {/* SECCIÓN 3: CAMBIAR CONTRASEÑA */}
            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: '14px 16px'
            }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy, #102f50)', marginBottom: 2 }}>
                Cambiar contraseña (Opcional)
              </div>
              <div style={{ fontSize: 11, color: '#64748b', marginBottom: 12 }}>
                Para proteger tu cuenta, confirma tu contraseña actual.
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 11, color: '#475569', display: 'block', marginBottom: 3 }}>
                    Contraseña actual
                  </label>
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    border: '1px solid #cbd5e1',
                    borderRadius: 8,
                    background: '#fff',
                    padding: '0 10px'
                  }}>
                    <input
                      type={showCurrentPass ? 'text' : 'password'}
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Ingresa clave actual para cambiar"
                      style={{ border: 'none', padding: '8px 0', width: '100%', fontSize: 12, outline: 'none' }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurrentPass(!showCurrentPass)}
                      style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8' }}
                    >
                      {showCurrentPass ? <EyeOff style={{ width: 14, height: 14 }} /> : <Eye style={{ width: 14, height: 14 }} />}
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 11, color: '#475569', display: 'block', marginBottom: 3 }}>
                      Nueva contraseña
                    </label>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      border: '1px solid #cbd5e1',
                      borderRadius: 8,
                      background: '#fff',
                      padding: '0 10px'
                    }}>
                      <input
                        type={showNewPass ? 'text' : 'password'}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Nueva clave"
                        style={{ border: 'none', padding: '8px 0', width: '100%', fontSize: 12, outline: 'none' }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPass(!showNewPass)}
                        style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8' }}
                      >
                        {showNewPass ? <EyeOff style={{ width: 14, height: 14 }} /> : <Eye style={{ width: 14, height: 14 }} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label style={{ fontSize: 11, color: '#475569', display: 'block', marginBottom: 3 }}>
                      Confirmar nueva
                    </label>
                    <div style={{
                      display: 'flex',
                      alignItems: 'center',
                      border: '1px solid #cbd5e1',
                      borderRadius: 8,
                      background: '#fff',
                      padding: '0 10px'
                    }}>
                      <input
                        type={showConfirmPass ? 'text' : 'password'}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repite clave"
                        style={{ border: 'none', padding: '8px 0', width: '100%', fontSize: 12, outline: 'none' }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPass(!showConfirmPass)}
                        style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#94a3b8' }}
                      >
                        {showConfirmPass ? <EyeOff style={{ width: 14, height: 14 }} /> : <Eye style={{ width: 14, height: 14 }} />}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div
            className="modal-footer"
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 10,
              padding: '14px 24px',
              borderTop: '1px solid #e2e8f0',
              background: '#fafcfd'
            }}
          >
            <button type="button" className="outline-btn" onClick={onClose} disabled={loading}>
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              style={{
                background: '#6366f1',
                color: '#fff',
                border: 'none',
                borderRadius: 8,
                padding: '9px 18px',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                boxShadow: '0 2px 8px rgba(99, 102, 241, 0.28)'
              }}
            >
              {loading ? (
                <>
                  <Loader2 className="spinner-icon" style={{ width: 14, height: 14 }} />
                  Guardando...
                </>
              ) : (
                <>
                  <Save style={{ width: 14, height: 14 }} />
                  Guardar cambios
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
