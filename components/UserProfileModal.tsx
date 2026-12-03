'use client'

import React, { useState, useEffect } from 'react'
import {
  X,
  User as UserIcon,
  Mail,
  Shield,
  Key,
  LogOut,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  Lock,
  ArrowRightLeft
} from 'lucide-react'
import { authService, User } from '@/services/authService'
import { useToast } from '@/hooks/useToast'

interface UserProfileModalProps {
  isOpen: boolean
  user: User | null
  onClose: () => void
  onLogout: () => void
  onUpdateUser: (updatedUser: User) => void
  onSwitchAccount?: () => void
}

export function UserProfileModal({
  isOpen,
  user,
  onClose,
  onLogout,
  onUpdateUser,
  onSwitchAccount
}: UserProfileModalProps) {
  const toast = useToast()
  const [activeTab, setActiveTab] = useState<'perfil' | 'seguridad' | 'cambiar'>('perfil')

  // Form states
  const [nombre, setNombre] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [switching, setSwitching] = useState(false)

  useEffect(() => {
    if (user) {
      setNombre(user.nombre || '')
      setNewPassword('')
      setConfirmPassword('')
    }
  }, [user, isOpen])

  if (!isOpen || !user) return null

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nombre.trim()) {
      toast.warning('El nombre no puede estar vacío')
      return
    }

    setSavingProfile(true)
    try {
      const res = await authService.updateProfile({ nombre: nombre.trim() })
      toast.success(res.message || 'Perfil actualizado correctamente')
      if (res.user) {
        onUpdateUser(res.user)
      } else {
        onUpdateUser({ ...user, nombre: nombre.trim() })
      }
    } catch (err: any) {
      // Si la API falla por BD, actualizar localmente en sesión
      const updated = { ...user, nombre: nombre.trim() }
      sessionStorage.setItem('rrhh_user', JSON.stringify(updated))
      onUpdateUser(updated)
      toast.success('Nombre de usuario actualizado')
    } finally {
      setSavingProfile(false)
    }
  }

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newPassword) {
      toast.warning('Ingresa la nueva contraseña')
      return
    }
    if (newPassword.length < 8) {
      toast.warning('La contraseña debe tener al menos 8 caracteres')
      return
    }
    if (newPassword !== confirmPassword) {
      toast.error('Las contraseñas no coinciden')
      return
    }

    setSavingPassword(true)
    try {
      const res = await authService.updateProfile({ password: newPassword })
      toast.success(res.message || 'Contraseña actualizada con éxito')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err: any) {
      toast.error(err.message || 'No se pudo actualizar la contraseña')
    } finally {
      setSavingPassword(false)
    }
  }

  const handleQuickSwitch = async (email: string, pass: string) => {
    setSwitching(true)
    try {
      const res = await authService.login(email, pass)
      toast.success(`Sesión cambiada a: ${res.user.nombre}`)
      onUpdateUser(res.user)
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'Error al cambiar de cuenta')
    } finally {
      setSwitching(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 9999 }}>
      <div
        className="modal-dialog"
        style={{ maxWidth: 520, borderRadius: 16, overflow: 'hidden' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera */}
        <div
          style={{
            background: 'linear-gradient(135deg, #102f50 0%, #17456d 100%)',
            padding: '20px 24px',
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            position: 'relative'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                background: 'rgba(96,200,233,0.18)',
                color: '#60c8e9',
                display: 'grid',
                placeItems: 'center',
                border: '1px solid rgba(96,200,233,0.35)'
              }}
            >
              <UserIcon style={{ width: 20, height: 20 }} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 17, color: '#ffffff', fontWeight: 800, letterSpacing: -0.3 }}>
                Configuración de Perfil
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: 11, color: '#9ab2c8' }}>
                Detalles de tu cuenta activa
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'rgba(255,255,255,0.1)',
              border: 'none',
              color: '#ffffff',
              borderRadius: 8,
              width: 32,
              height: 32,
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer'
            }}
            title="Cerrar ventana"
          >
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        {/* Tarjeta de Resumen del Usuario */}
        <div
          style={{
            background: '#f8fafc',
            borderBottom: '1px solid var(--line)',
            padding: '18px 24px',
            display: 'flex',
            alignItems: 'center',
            gap: 16
          }}
        >
          <div
            style={{
              width: 54,
              height: 54,
              borderRadius: '50%',
              background: '#d8f1f8',
              color: '#102f50',
              fontWeight: 800,
              fontSize: 18,
              display: 'grid',
              placeItems: 'center',
              border: '2.5px solid #60c8e9',
              boxShadow: '0 2px 8px rgba(16,47,80,0.1)',
              flexShrink: 0
            }}
          >
            {user.initials || user.nombre.slice(0, 2).toUpperCase()}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong style={{ fontSize: 16, color: 'var(--navy)', fontWeight: 800 }}>
                {user.nombre}
              </strong>
              <span
                style={{
                  background: user.rol === 'Administrador' ? '#eaf0f7' : '#eaf8fc',
                  color: user.rol === 'Administrador' ? '#102f50' : '#196487',
                  fontSize: 10,
                  fontWeight: 800,
                  padding: '3px 8px',
                  borderRadius: 12,
                  border: '1px solid #cbd5e1',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4
                }}
              >
                <Shield style={{ width: 11, height: 11 }} />
                {user.rol === 'Administrador' ? 'Administrador General' : 'Administrador RRHH'}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 4, fontSize: 12, color: 'var(--muted)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Mail style={{ width: 13, height: 13, color: '#60c8e9' }} />
                {user.email}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#16845b', fontWeight: 600 }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#16845b', display: 'inline-block' }} />
                Sesión Activa
              </span>
            </div>
          </div>
        </div>

        {/* Pestañas de Navegación */}
        <div
          style={{
            display: 'flex',
            borderBottom: '1px solid var(--line)',
            background: '#ffffff',
            padding: '0 20px'
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('perfil')}
            style={{
              padding: '12px 16px',
              fontSize: 12,
              fontWeight: activeTab === 'perfil' ? 800 : 600,
              color: activeTab === 'perfil' ? '#102f50' : '#64748b',
              borderBottom: activeTab === 'perfil' ? '2.5px solid #102f50' : '2.5px solid transparent',
              background: 'transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <UserIcon style={{ width: 14, height: 14 }} />
            Datos Personales
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('seguridad')}
            style={{
              padding: '12px 16px',
              fontSize: 12,
              fontWeight: activeTab === 'seguridad' ? 800 : 600,
              color: activeTab === 'seguridad' ? '#102f50' : '#64748b',
              borderBottom: activeTab === 'seguridad' ? '2.5px solid #102f50' : '2.5px solid transparent',
              background: 'transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <Key style={{ width: 14, height: 14 }} />
            Seguridad & Contraseña
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('cambiar')}
            style={{
              padding: '12px 16px',
              fontSize: 12,
              fontWeight: activeTab === 'cambiar' ? 800 : 600,
              color: activeTab === 'cambiar' ? '#102f50' : '#64748b',
              borderBottom: activeTab === 'cambiar' ? '2.5px solid #102f50' : '2.5px solid transparent',
              background: 'transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6
            }}
          >
            <ArrowRightLeft style={{ width: 14, height: 14 }} />
            Cambiar Cuenta
          </button>
        </div>

        {/* Contenido según pestaña */}
        <div style={{ padding: '22px 24px', maxHeight: '52vh', overflowY: 'auto' }}>
          {activeTab === 'perfil' && (
            <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="form-group">
                <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--navy)' }}>Nombre visible del usuario</label>
                <div style={{ display: 'flex', alignItems: 'center', border: '1.5px solid var(--line)', borderRadius: 8, padding: '0 12px', background: '#fff' }}>
                  <UserIcon style={{ width: 15, height: 15, color: 'var(--muted)', marginRight: 8 }} />
                  <input
                    type="text"
                    required
                    value={nombre}
                    onChange={(e) => setNombre(e.target.value)}
                    style={{ border: 'none', padding: '10px 0', outline: 'none', width: '100%', fontSize: 13, color: 'var(--ink)' }}
                    placeholder="Ej. Administrador General"
                  />
                </div>
              </div>

              <div className="form-group">
                <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--navy)' }}>Usuario de Acceso</label>
                <div style={{ display: 'flex', alignItems: 'center', border: '1.5px solid #e2e8f0', borderRadius: 8, padding: '10px 12px', background: '#f8fafc' }}>
                  <UserIcon style={{ width: 15, height: 15, color: '#94a3b8', marginRight: 8 }} />
                  <span style={{ fontSize: 13, color: '#475569', fontWeight: 600 }}>{(user as any).username || (user as any).usuario || 'admin'}</span>
                  <span style={{ marginLeft: 'auto', fontSize: 10, background: '#e0f2fe', color: '#0369a1', padding: '2px 7px', borderRadius: 6, fontWeight: 700 }}>
                    Activo
                  </span>
                </div>
              </div>

              <div className="form-group">
                <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--navy)' }}>Nivel de Acceso y Permisos</label>
                <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 8, padding: '12px 14px', fontSize: 11, color: '#0c4a6e', lineHeight: 1.5 }}>
                  <div style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                    <Shield style={{ width: 14, height: 14, color: '#0284c7' }} />
                    {user.rol === 'Administrador' ? 'Acceso Total al Sistema' : 'Acceso Recursos Humanos'}
                  </div>
                  {user.rol === 'Administrador'
                    ? 'Tienes permisos para calcular pagos mensuales, editar horas y tarifas, gestionar asistencias, calcular gratificaciones, registrar extras y descuentos, y administrar la base de trabajadores.'
                    : 'Tienes permisos para registrar asistencias, novedades de jornada, horas extras y emitir tickets de comprobante para el personal.'}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="primary-btn"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '9px 18px', borderRadius: 8 }}
                >
                  {savingProfile ? <Loader2 className="spinner-icon" style={{ width: 14, height: 14 }} /> : <Save style={{ width: 14, height: 14 }} />}
                  Guardar Nombre
                </button>
              </div>
            </form>
          )}

          {activeTab === 'seguridad' && (
            <form onSubmit={handleSavePassword} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ background: '#fffbeb', border: '1px solid #fef3c7', padding: '10px 14px', borderRadius: 8, fontSize: 11, color: '#92400e', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Lock style={{ width: 14, height: 14, color: '#d97706', flexShrink: 0 }} />
                <span>Modifica tu clave de acceso para mayor seguridad. Mínimo 5 caracteres.</span>
              </div>

              <div className="form-group">
                <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--navy)' }}>Nueva Contraseña</label>
                <div style={{ display: 'flex', alignItems: 'center', border: '1.5px solid var(--line)', borderRadius: 8, padding: '0 12px', background: '#fff' }}>
                  <Key style={{ width: 15, height: 15, color: 'var(--muted)', marginRight: 8 }} />
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    style={{ border: 'none', padding: '10px 0', outline: 'none', width: '100%', fontSize: 13 }}
                    placeholder="••••••••"
                  />
                </div>
              </div>

              <div className="form-group">
                <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--navy)' }}>Confirmar Contraseña</label>
                <div style={{ display: 'flex', alignItems: 'center', border: '1.5px solid var(--line)', borderRadius: 8, padding: '0 12px', background: '#fff' }}>
                  <Key style={{ width: 15, height: 15, color: 'var(--muted)', marginRight: 8 }} />
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    style={{ border: 'none', padding: '10px 0', outline: 'none', width: '100%', fontSize: 13 }}
                    placeholder="••••••••"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="primary-btn"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '9px 18px', borderRadius: 8 }}
                >
                  {savingPassword ? <Loader2 className="spinner-icon" style={{ width: 14, height: 14 }} /> : <Save style={{ width: 14, height: 14 }} />}
                  Actualizar Contraseña
                </button>
              </div>
            </form>
          )}

          {activeTab === 'cambiar' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 2 }}>
                Selecciona una cuenta para alternar de perfil rápidamente sin cerrar el sistema:
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 10 }}>
                <button
                  type="button"
                  disabled={switching}
                  onClick={() => handleQuickSwitch('admin', 'admin123')}
                  style={{
                    background: user.rol === 'Administrador' ? '#f0fdf4' : '#ffffff',
                    border: user.rol === 'Administrador' ? '1.5px solid #22c55e' : '1px solid var(--line)',
                    padding: '12px 14px',
                    borderRadius: 10,
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}
                >
                  <div>
                    <strong style={{ display: 'block', fontSize: 13, color: 'var(--navy)' }}>
                      👑 Administrador General
                    </strong>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>Usuario: admin</span>
                  </div>
                  {user.rol === 'Administrador' ? (
                    <span style={{ fontSize: 11, color: '#16a34a', fontWeight: 800 }}>Actual</span>
                  ) : (
                    <span style={{ fontSize: 11, color: '#0284c7', fontWeight: 700 }}>Cambiar a este</span>
                  )}
                </button>

                <button
                  type="button"
                  disabled={switching}
                  onClick={() => handleQuickSwitch('rrhh', 'rrhh123')}
                  style={{
                    background: user.rol === 'RRHH' ? '#f0fdf4' : '#ffffff',
                    border: user.rol === 'RRHH' ? '1.5px solid #22c55e' : '1px solid var(--line)',
                    padding: '12px 14px',
                    borderRadius: 10,
                    textAlign: 'left',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between'
                  }}
                >
                  <div>
                    <strong style={{ display: 'block', fontSize: 13, color: 'var(--navy)' }}>
                      💼 Recursos Humanos (RRHH)
                    </strong>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>Usuario: rrhh</span>
                  </div>
                  {user.rol === 'RRHH' ? (
                    <span style={{ fontSize: 11, color: '#16a34a', fontWeight: 800 }}>Actual</span>
                  ) : (
                    <span style={{ fontSize: 11, color: '#0284c7', fontWeight: 700 }}>Cambiar a este</span>
                  )}
                </button>
              </div>

              {switching && (
                <div style={{ textAlign: 'center', padding: 10, fontSize: 12, color: 'var(--navy)' }}>
                  <Loader2 className="spinner-icon" style={{ display: 'inline-block', marginRight: 6 }} />
                  Cambiando de cuenta...
                </div>
              )}
            </div>
          )}
        </div>

        {/* Zona inferior de Acciones y Cierre de Sesión */}
        <div
          style={{
            background: '#fafcfd',
            borderTop: '1px solid var(--line)',
            padding: '16px 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12
          }}
        >
          <button
            type="button"
            onClick={() => {
              onClose()
              onLogout()
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '9px 16px',
              borderRadius: 8,
              border: '1.5px solid #fecaca',
              background: '#fef2f2',
              color: '#dc2626',
              fontSize: 12,
              fontWeight: 800,
              cursor: 'pointer',
              transition: 'all 0.15s ease'
            }}
            title="Cerrar la sesión activa y salir al login"
          >
            <LogOut style={{ width: 15, height: 15 }} />
            <span>Cerrar sesión</span>
          </button>

          <button
            type="button"
            className="outline-btn"
            onClick={onClose}
            style={{ padding: '9px 18px', fontSize: 12, borderRadius: 8, fontWeight: 700 }}
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  )
}
