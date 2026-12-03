'use client'

import { useEffect, useState } from 'react'

import {
  User as UserIcon,
  ShieldCheck,
  Lock,
  Save,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  Camera,
  ShieldAlert
} from 'lucide-react'
import { authService, User } from '@/services/authService'
import { useToast } from '@/hooks/useToast'
import { AVATAR_OPTIONS, getAvatarUrl } from '@/lib/avatars'

interface SystemConfigViewProps {
  currentUser: User
  onUpdateCurrentUser: (updated: User) => void
}

export function SystemConfigView({
  currentUser,
  onUpdateCurrentUser
}: SystemConfigViewProps) {
  const toast = useToast()

  // Estado para Mi Perfil
  const [nombre, setNombre] = useState(currentUser.nombre || '')
  const [savingNombre, setSavingNombre] = useState(false)
  const [nombreSuccess, setNombreSuccess] = useState(false)

  // Estado para Avatar
  const [selectedAvatar, setSelectedAvatar] = useState(currentUser.avatar || AVATAR_OPTIONS[0].id)
  const [savingAvatar, setSavingAvatar] = useState(false)
  const [avatarSuccess, setAvatarSuccess] = useState(false)

  // Estado para Cambiar Contraseña
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showCurrentPass, setShowCurrentPass] = useState(false)
  const [showNewPass, setShowNewPass] = useState(false)
  const [showConfirmPass, setShowConfirmPass] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordSuccess, setPasswordSuccess] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)

  useEffect(() => {
    if (currentUser) {
      setNombre(currentUser.nombre || '')
      setSelectedAvatar(currentUser.avatar || AVATAR_OPTIONS[0].id)
    }
  }, [currentUser])

  // 1. Guardar Nombre
  const handleSaveNombre = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!nombre.trim()) {
      toast.warning('El nombre es requerido')
      return
    }

    setSavingNombre(true)
    setNombreSuccess(false)
    try {
      const res = await authService.updateProfile({ nombre: nombre.trim() })
      const updated = res.user || { ...currentUser, nombre: nombre.trim() }
      onUpdateCurrentUser(updated)
      setNombreSuccess(true)
      toast.success('Nombre actualizado exitosamente')
      setTimeout(() => setNombreSuccess(false), 3000)
    } catch (err: any) {
      toast.error(err.message || 'No se pudo actualizar el nombre')
    } finally {
      setSavingNombre(false)
    }
  }

  // 2. Guardar Avatar
  const handleSaveAvatar = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingAvatar(true)
    setAvatarSuccess(false)
    try {
      const res = await authService.updateProfile({ avatar: selectedAvatar })
      const updated = res.user || { ...currentUser, avatar: selectedAvatar }
      onUpdateCurrentUser(updated)
      setAvatarSuccess(true)
      toast.success('Avatar guardado exitosamente')
      setTimeout(() => setAvatarSuccess(false), 3000)
    } catch (err: any) {
      toast.error(err.message || 'No se pudo guardar el avatar')
    } finally {
      setSavingAvatar(false)
    }
  }

  // 3. Cambiar Contraseña
  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordError(null)
    setPasswordSuccess(false)

    if (!currentPassword) {
      setPasswordError('Por favor ingresa tu contraseña actual para confirmar.')
      toast.warning('Ingresa tu contraseña actual')
      return
    }

    if (!newPassword) {
      setPasswordError('Debes ingresar la nueva contraseña.')
      return
    }

    if (newPassword.length < 8) {
      setPasswordError('La nueva contraseña debe tener al menos 8 caracteres.')
      toast.warning('Contraseña demasiado corta')
      return
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('La confirmación de la contraseña no coincide.')
      toast.error('Las contraseñas no coinciden')
      return
    }

    setSavingPassword(true)
    try {
      await authService.updateProfile({
        currentPassword,
        password: newPassword
      })
      setPasswordSuccess(true)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      toast.success('Contraseña modificada correctamente')
      setTimeout(() => setPasswordSuccess(false), 4000)
    } catch (err: any) {
      const msg = err.message || 'Error al cambiar la contraseña. Verifica tu clave actual.'
      setPasswordError(msg)
      toast.error(msg)
    } finally {
      setSavingPassword(false)
    }
  }

  const roleName = currentUser.rol === 'Administrador' ? 'ADMINISTRADOR' : 'RRHH'
  const usernameDisplay = currentUser.usuario || (currentUser.rol === 'Administrador' ? 'ADMIN' : 'RRHH')

  return (
    <div style={{ maxWidth: 1180, margin: '0 auto', paddingBottom: 40 }}>
      {/* Cabecera de la sección */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted, #64748b)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 }}>
          Sistema / Configuración
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--navy, #102f50)', margin: 0 }}>
          Configuración del Sistema
        </h1>
        <p style={{ margin: '6px 0 0', color: 'var(--muted, #64748b)', fontSize: 13 }}>
          Administra tu perfil, tu avatar y tu contraseña.
        </p>
      </div>

        <>
          {/* Banner Informativo de Acceso Restringido */}
          <div style={{
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            borderRadius: 12,
            padding: '12px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 24,
            gap: 12
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <ShieldCheck style={{ width: 20, height: 20, color: '#16a34a', flexShrink: 0 }} />
              <span style={{ fontSize: 13, color: '#166534', fontWeight: 600 }}>
                Acceso exclusivo para <strong>Administrador</strong> y <strong>RRHH</strong>. Los trabajadores no tienen acceso al sistema.
              </span>
            </div>
            <span style={{
              fontSize: 11,
              fontWeight: 700,
              background: '#dcfce7',
              color: '#15803d',
              padding: '4px 10px',
              borderRadius: 20
            }}>
              Rol: {roleName}
            </span>
          </div>

          {/* Fila Superior: 2 Columnas (Mi Perfil y Avatar) */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
            gap: 22,
            marginBottom: 22
          }}>
        {/* TARJETA 1: MI PERFIL */}
        <div style={{
          background: '#ffffff',
          borderRadius: 14,
          border: '1px solid #e2e8f0',
          boxShadow: '0 4px 16px rgba(16, 47, 80, 0.04)',
          padding: '24px 26px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, color: 'var(--navy, #102f50)', margin: 0 }}>
                Mi perfil
              </h2>
              <span style={{
                fontSize: 11,
                fontWeight: 700,
                color: '#6366f1',
                background: '#eef2ff',
                padding: '3px 8px',
                borderRadius: 6
              }}>
                Perfil Activo
              </span>
            </div>
            <p style={{ margin: '0 0 20px', color: '#64748b', fontSize: 13 }}>
              Actualiza la información visible de tu cuenta.
            </p>

            <form onSubmit={handleSaveNombre}>
              {/* Campo Usuario (Fijo/Readonly) */}
              <div style={{ marginBottom: 16 }}>
                <label style={{
                  display: 'block',
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#475569',
                  marginBottom: 6
                }}>
                  Usuario
                </label>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  background: '#f8fafc',
                  border: '1.5px solid #e2e8f0',
                  borderRadius: 9,
                  padding: '10px 14px',
                  color: '#1e293b',
                  fontWeight: 700,
                  fontSize: 13,
                  letterSpacing: 0.5
                }}>
                  <UserIcon style={{ width: 16, height: 16, color: '#94a3b8', marginRight: 10 }} />
                  <span>{usernameDisplay}</span>
                  <span style={{
                    marginLeft: 'auto',
                    fontSize: 10,
                    fontWeight: 700,
                    background: '#e2e8f0',
                    color: '#475569',
                    padding: '2px 8px',
                    borderRadius: 4
                  }}>
                    LOGIN DIRECTO
                  </span>
                </div>
              </div>

              {/* Campo Nombre (Editable) */}
              <div style={{ marginBottom: 20 }}>
                <label style={{
                  display: 'block',
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#475569',
                  marginBottom: 6
                }}>
                  Nombre <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej: Administrador"
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    fontSize: 14,
                    color: '#0f172a',
                    background: '#ffffff',
                    border: '1.5px solid #cbd5e1',
                    borderRadius: 9,
                    outline: 'none',
                    transition: 'border-color 0.2s',
                    boxSizing: 'border-box'
                  }}
                  onFocus={(e) => (e.target.style.borderColor = '#6366f1')}
                  onBlur={(e) => (e.target.style.borderColor = '#cbd5e1')}
                />
              </div>

              {nombreSuccess && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12,
                  color: '#16a34a',
                  marginBottom: 12,
                  background: '#f0fdf4',
                  padding: '8px 12px',
                  borderRadius: 6
                }}>
                  <CheckCircle2 style={{ width: 15, height: 15 }} />
                  <span>Nombre guardado con éxito.</span>
                </div>
              )}

              <button
                type="submit"
                disabled={savingNombre}
                style={{
                  background: '#6366f1',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: 8,
                  padding: '10px 18px',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  boxShadow: '0 2px 8px rgba(99, 102, 241, 0.28)',
                  transition: 'background 0.2s, transform 0.1s'
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = '#4f46e5')}
                onMouseLeave={(e) => (e.currentTarget.style.background = '#6366f1')}
              >
                {savingNombre ? (
                  <>
                    <Loader2 className="spinner-icon" style={{ width: 15, height: 15 }} />
                    Guardando...
                  </>
                ) : (
                  <>
                    <Save style={{ width: 15, height: 15 }} />
                    Guardar nombre
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        {/* TARJETA 2: AVATAR */}
        <div style={{
          background: '#ffffff',
          borderRadius: 14,
          border: '1px solid #e2e8f0',
          boxShadow: '0 4px 16px rgba(16, 47, 80, 0.04)',
          padding: '24px 26px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <h2 style={{ fontSize: 18, fontWeight: 700, color: 'var(--navy, #102f50)', margin: 0 }}>
                Avatar
              </h2>
              <span style={{
                fontSize: 11,
                fontWeight: 700,
                color: '#0284c7',
                background: '#f0f9ff',
                padding: '3px 8px',
                borderRadius: 6
              }}>
                Identidad Visual
              </span>
            </div>
            <p style={{ margin: '0 0 18px', color: '#64748b', fontSize: 13 }}>
              Elige la imagen que te representa en la aplicación.
            </p>

            <form onSubmit={handleSaveAvatar}>
              {/* Vista previa del avatar */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: 16,
                padding: '12px 16px',
                background: '#f8fafc',
                borderRadius: 12,
                border: '1.5px dashed #cbd5e1',
                marginBottom: 18
              }}>
                <div style={{
                  width: 58,
                  height: 58,
                  borderRadius: '50%',
                  overflow: 'hidden',
                  boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
                  border: '3px solid #ffffff',
                  flexShrink: 0,
                  background: '#e2e8f0',
                  display: 'grid',
                  placeItems: 'center'
                }}>
                  <img
                    src={getAvatarUrl(selectedAvatar)}
                    alt="Vista previa"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#1e293b' }}>
                    Vista previa
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    Se mostrará en la barra superior y comentarios.
                  </div>
                </div>
              </div>

              {/* Selector Desplegable */}
              <div style={{ marginBottom: 14 }}>
                <label style={{
                  display: 'block',
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#475569',
                  marginBottom: 6
                }}>
                  Avatar
                </label>
                <div style={{ position: 'relative' }}>
                  <select
                    value={selectedAvatar}
                    onChange={(e) => setSelectedAvatar(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      fontSize: 13,
                      color: '#0f172a',
                      background: '#ffffff',
                      border: '1.5px solid #cbd5e1',
                      borderRadius: 9,
                      outline: 'none',
                      cursor: 'pointer',
                      appearance: 'auto',
                      fontWeight: 500
                    }}
                  >
                    {AVATAR_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label} ({opt.category})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Galería rápida de miniaturas para elegir con un clic */}
              <div style={{
                display: 'flex',
                gap: 8,
                overflowX: 'auto',
                paddingBottom: 6,
                marginBottom: 18
              }}>
                {AVATAR_OPTIONS.map((opt) => {
                  const isSelected = selectedAvatar === opt.id
                  return (
                    <button
                      type="button"
                      key={opt.id}
                      onClick={() => setSelectedAvatar(opt.id)}
                      title={opt.label}
                      style={{
                        border: isSelected ? '2px solid #6366f1' : '1px solid #e2e8f0',
                        borderRadius: '50%',
                        padding: 2,
                        background: isSelected ? '#ede9fe' : '#ffffff',
                        cursor: 'pointer',
                        flexShrink: 0,
                        transition: 'all 0.15s ease',
                        transform: isSelected ? 'scale(1.1)' : 'scale(1)'
                      }}
                    >
                      <img
                        src={opt.svgContent}
                        alt={opt.label}
                        style={{ width: 34, height: 34, borderRadius: '50%', display: 'block' }}
                      />
                    </button>
                  )
                })}
              </div>

              {avatarSuccess && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12,
                  color: '#16a34a',
                  marginBottom: 12,
                  background: '#f0fdf4',
                  padding: '8px 12px',
                  borderRadius: 6
                }}>
                  <CheckCircle2 style={{ width: 15, height: 15 }} />
                  <span>Avatar guardado con éxito.</span>
                </div>
              )}

              <button
                type="submit"
                disabled={savingAvatar}
                style={{
                  background: '#6366f1',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: 8,
                  padding: '10px 18px',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  boxShadow: '0 2px 8px rgba(99, 102, 241, 0.28)',
                  transition: 'background 0.2s, transform 0.1s'
                }}
                onMouseEnter={(e) => (e.currentTarget.style.background = '#4f46e5')}
                onMouseLeave={(e) => (e.currentTarget.style.background = '#6366f1')}
              >
                {savingAvatar ? (
                  <>
                    <Loader2 className="spinner-icon" style={{ width: 15, height: 15 }} />
                    Guardando...
                  </>
                ) : (
                  <>
                    <Save style={{ width: 15, height: 15 }} />
                    Guardar avatar
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* TARJETA 3: CAMBIAR CONTRASEÑA (Fila Inferior de Ancho Completo) */}
      <div style={{
        background: '#ffffff',
        borderRadius: 14,
        border: '1px solid #e2e8f0',
        boxShadow: '0 4px 16px rgba(16, 47, 80, 0.04)',
        padding: '26px 28px'
      }}>
        <div style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ fontSize: 18, fontWeight: 700, color: 'var(--navy, #102f50)', margin: 0 }}>
              Cambiar contraseña
            </h2>
            <span style={{
              fontSize: 11,
              fontWeight: 700,
              color: '#d97706',
              background: '#fef3c7',
              padding: '3px 8px',
              borderRadius: 6
            }}>
              Seguridad de Acceso
            </span>
          </div>
          <p style={{ margin: '6px 0 0', color: '#64748b', fontSize: 13 }}>
            Para proteger tu cuenta, confirma tu contraseña actual antes de establecer la nueva clave.
          </p>
        </div>

        {passwordError && (
          <div style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 8,
            padding: '10px 14px',
            fontSize: 13,
            color: '#b91c1c',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            marginBottom: 18
          }}>
            <AlertCircle style={{ width: 17, height: 17, flexShrink: 0 }} />
            <span>{passwordError}</span>
          </div>
        )}

        {passwordSuccess && (
          <div style={{
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            borderRadius: 8,
            padding: '10px 14px',
            fontSize: 13,
            color: '#15803d',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            marginBottom: 18
          }}>
            <CheckCircle2 style={{ width: 17, height: 17, flexShrink: 0 }} />
            <span>¡Contraseña actualizada con éxito! Utiliza tu nueva clave en el próximo inicio de sesión.</span>
          </div>
        )}

        <form onSubmit={handleSavePassword}>
          {/* Grid de 3 campos en una sola fila */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 16,
            marginBottom: 20
          }}>
            {/* 1. Contraseña actual */}
            <div>
              <label style={{
                display: 'block',
                fontSize: 12,
                fontWeight: 600,
                color: '#475569',
                marginBottom: 6
              }}>
                Contraseña actual
              </label>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                border: '1.5px solid #cbd5e1',
                borderRadius: 9,
                padding: '0 12px',
                background: '#ffffff',
                transition: 'border-color 0.2s'
              }}>
                <input
                  type={showCurrentPass ? 'text' : 'password'}
                  required
                  placeholder="Contraseña actual"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  style={{
                    border: 'none',
                    padding: '10px 0',
                    outline: 'none',
                    width: '100%',
                    fontSize: 13,
                    color: '#0f172a'
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPass(!showCurrentPass)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#94a3b8',
                    padding: 4
                  }}
                  title={showCurrentPass ? 'Ocultar' : 'Mostrar'}
                >
                  {showCurrentPass ? <EyeOff style={{ width: 15, height: 15 }} /> : <Eye style={{ width: 15, height: 15 }} />}
                </button>
              </div>
            </div>

            {/* 2. Nueva contraseña */}
            <div>
              <label style={{
                display: 'block',
                fontSize: 12,
                fontWeight: 600,
                color: '#475569',
                marginBottom: 6
              }}>
                Nueva contraseña
              </label>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                border: '1.5px solid #cbd5e1',
                borderRadius: 9,
                padding: '0 12px',
                background: '#ffffff',
                transition: 'border-color 0.2s'
              }}>
                <input
                  type={showNewPass ? 'text' : 'password'}
                  required
                  placeholder="Nueva contraseña"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  style={{
                    border: 'none',
                    padding: '10px 0',
                    outline: 'none',
                    width: '100%',
                    fontSize: 13,
                    color: '#0f172a'
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPass(!showNewPass)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#94a3b8',
                    padding: 4
                  }}
                  title={showNewPass ? 'Ocultar' : 'Mostrar'}
                >
                  {showNewPass ? <EyeOff style={{ width: 15, height: 15 }} /> : <Eye style={{ width: 15, height: 15 }} />}
                </button>
              </div>
            </div>

            {/* 3. Confirmar nueva contraseña */}
            <div>
              <label style={{
                display: 'block',
                fontSize: 12,
                fontWeight: 600,
                color: '#475569',
                marginBottom: 6
              }}>
                Confirmar nueva contraseña
              </label>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                border: '1.5px solid #cbd5e1',
                borderRadius: 9,
                padding: '0 12px',
                background: '#ffffff',
                transition: 'border-color 0.2s'
              }}>
                <input
                  type={showConfirmPass ? 'text' : 'password'}
                  required
                  placeholder="Confirmar nueva contraseña"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  style={{
                    border: 'none',
                    padding: '10px 0',
                    outline: 'none',
                    width: '100%',
                    fontSize: 13,
                    color: '#0f172a'
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPass(!showConfirmPass)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#94a3b8',
                    padding: 4
                  }}
                  title={showConfirmPass ? 'Ocultar' : 'Mostrar'}
                >
                  {showConfirmPass ? <EyeOff style={{ width: 15, height: 15 }} /> : <Eye style={{ width: 15, height: 15 }} />}
                </button>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={savingPassword}
            style={{
              background: '#6366f1',
              color: '#ffffff',
              border: 'none',
              borderRadius: 8,
              padding: '11px 22px',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              boxShadow: '0 2px 8px rgba(99, 102, 241, 0.28)',
              transition: 'background 0.2s, transform 0.1s'
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = '#4f46e5')}
            onMouseLeave={(e) => (e.currentTarget.style.background = '#6366f1')}
          >
            {savingPassword ? (
              <>
                <Loader2 className="spinner-icon" style={{ width: 15, height: 15 }} />
                Verificando...
              </>
            ) : (
              <>
                <KeyRound style={{ width: 15, height: 15 }} />
                Cambiar contraseña
              </>
            )}
          </button>
        </form>
      </div>

        </>
    </div>
  )
}
