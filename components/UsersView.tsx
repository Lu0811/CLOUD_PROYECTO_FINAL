'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Eye, EyeOff, Loader2, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, UserCheck, UserX, Wand2, X } from 'lucide-react'
import { authService, type SystemUser, type User } from '@/services/authService'
import { useToast } from '@/hooks/useToast'
import { useConfirm } from './ConfirmDialog'
import { LoadingState, ErrorState } from './FeedbackStates'

// Administración → Usuarios: quienes entran al sistema (la dueña, RRHH).
// Cada usuario tiene nombre completo, usuario, contraseña y rol.

const ROLE_INFO: Record<string, string> = {
  Administrador: 'Todo el sistema, incluido usuarios, anular pagos y configuración.',
  RRHH: 'Asistencia, tareo, extras, descuentos y liquidaciones.'
}

/** "Ana Lucía Torres" → "ana.torres" (sugerencia de usuario). */
function suggestUsername(name: string) {
  const parts = name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z\s]/g, '').split(/\s+/).filter(Boolean)
  if (!parts.length) return ''
  return parts.length > 2 ? `${parts[0]}.${parts[parts.length - 2]}` : parts.join('.')
}

function randomPassword() {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  return Array.from(bytes, b => chars[b % chars.length]).join('')
}

/** Crear o editar un usuario. */
function UserFormDialog({ user, isMe, onClose, onSaved }: { user: SystemUser | null; isMe: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const editing = Boolean(user)
  const [form, setForm] = useState({
    nombre: user?.nombre || '',
    username: user?.username || '',
    rol: user?.rol || 'RRHH',
    password: '',
    mustChange: true
  })
  const [touchedUser, setTouchedUser] = useState(editing)
  const [showPassword, setShowPassword] = useState(false)
  const [saving, setSaving] = useState(false)

  const setName = (nombre: string) => setForm(f => ({ ...f, nombre, username: touchedUser ? f.username : suggestUsername(nombre) }))
  const passwordProblem = form.password && form.password.length < 8 ? 'Mínimo 8 caracteres.' : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editing && !form.password) return toast.error('Escribe la contraseña del usuario.')
    if (passwordProblem) return toast.error(`La contraseña debe tener al menos 8 caracteres.`)
    setSaving(true)
    try {
      if (editing && user) {
        await authService.updateUser(user.id, {
          nombre: form.nombre, username: form.username.trim(), rol: form.rol,
          ...(form.password ? { password: form.password, debe_cambiar_clave: form.mustChange } : {})
        })
        toast.success('Usuario actualizado')
      } else {
        await authService.createUser({
          nombre: form.nombre, username: form.username.trim(), rol: form.rol, password: form.password, debe_cambiar_clave: form.mustChange
        })
        toast.success(`Usuario "${form.username.trim()}" creado`)
      }
      onSaved()
    } catch (err: any) {
      toast.error(err.message || 'No se pudo guardar el usuario')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal-dialog" style={{ maxWidth: 520 }}>
        <div className="modal-header">
          <h3>{editing ? 'Editar usuario' : 'Nuevo usuario'}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X /></button>
        </div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <div className="form-group">
              <label>Nombre completo *</label>
              <input required autoFocus value={form.nombre} onChange={e => setName(e.target.value)} placeholder="Nombre y apellidos" />
            </div>
            <div className="form-grid-2">
              <div className="form-group">
                <label>Usuario *</label>
                <input required value={form.username} autoComplete="off"
                  onChange={e => { setTouchedUser(true); setForm(f => ({ ...f, username: e.target.value.replace(/\s/g, '') })) }}
                  placeholder="ej. ana.torres" />
                <small className="form-hint" style={{ marginTop: 0 }}>Con esto ingresa al sistema (sin espacios).</small>
              </div>
              <div className="form-group">
                <label>Rol *</label>
                <select value={form.rol} disabled={isMe} onChange={e => setForm(f => ({ ...f, rol: e.target.value as SystemUser['rol'] }))}
                  title={isMe ? 'No puedes cambiar tu propio rol' : undefined}>
                  <option value="RRHH">RRHH</option>
                  <option value="Administrador">Administrador</option>
                </select>
                <small className="form-hint" style={{ marginTop: 0 }}>{ROLE_INFO[form.rol]}</small>
              </div>
            </div>
            <div className="form-group">
              <label>{editing ? 'Nueva contraseña' : 'Contraseña *'}</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={form.password}
                    onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                    placeholder={editing ? 'Déjala vacía para no cambiarla' : 'Mínimo 8 caracteres'}
                    style={{ paddingRight: 38 }}
                    aria-invalid={Boolean(passwordProblem)}
                  />
                  <button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                    style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', display: 'grid' }}>
                    {showPassword ? <EyeOff style={{ width: 16, height: 16 }} /> : <Eye style={{ width: 16, height: 16 }} />}
                  </button>
                </div>
                <button type="button" className="outline-btn" title="Generar una contraseña al azar"
                  onClick={() => { setForm(f => ({ ...f, password: randomPassword() })); setShowPassword(true) }}>
                  <Wand2 /> Generar
                </button>
              </div>
              {passwordProblem && <small style={{ color: 'var(--bad)', fontSize: 11.5 }}>{passwordProblem}</small>}
            </div>
            {(!editing || form.password) && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#334155', cursor: 'pointer' }}>
                <input type="checkbox" checked={form.mustChange} onChange={e => setForm(f => ({ ...f, mustChange: e.target.checked }))} style={{ width: 15, height: 15, accentColor: 'var(--navy)' }} />
                Pedir que la cambie por una propia al ingresar
              </label>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" className="outline-btn" onClick={onClose} disabled={saving}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={saving}>{saving && <Loader2 className="spinner-icon" />} {editing ? 'Guardar cambios' : 'Crear usuario'}</button>
          </div>
        </form>
      </div>
    </div>
  )
}

export function UsersView({ currentUser }: { currentUser: User }) {
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  const [users, setUsers] = useState<SystemUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<{ user: SystemUser | null } | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setUsers(await authService.listUsers())
    } catch (err: any) {
      setError(err.message || 'No se pudieron cargar los usuarios')
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const counts = useMemo(() => ({
    activos: users.filter(u => u.estado === 'Activo').length,
    admins: users.filter(u => u.estado === 'Activo' && u.rol === 'Administrador').length
  }), [users])

  const toggleStatus = async (u: SystemUser) => {
    const off = u.estado === 'Activo'
    const ok = await confirm(off
      ? { title: 'Desactivar usuario', message: <>¿Quitarle el acceso al sistema a <strong>{u.nombre}</strong>?</>, warning: 'Ya no podrá ingresar. Se puede volver a activar cuando quieras.', confirmText: 'Desactivar', tone: 'danger' }
      : { title: 'Activar usuario', message: <>¿Devolverle el acceso a <strong>{u.nombre}</strong>?</>, confirmText: 'Activar' })
    if (!ok) return
    setBusyId(u.id)
    try {
      await authService.setUserStatus(u.id, off ? 'Inactivo' : 'Activo')
      toast.success(off ? 'Usuario desactivado' : 'Usuario activado')
      await load()
    } catch (err: any) {
      toast.error(err.message || 'No se pudo completar la acción')
    } finally {
      setBusyId(null)
    }
  }

  const removeUser = async (u: SystemUser) => {
    const ok = await confirm({
      title: 'Eliminar usuario',
      message: <>¿Eliminar definitivamente el usuario de <strong>{u.nombre}</strong> ({u.username})?</>,
      warning: 'No se puede deshacer. Los pagos y registros que hizo conservan su nombre. Si solo quieres quitarle el acceso por un tiempo, usa "Desactivar".',
      confirmText: 'Eliminar',
      tone: 'danger'
    })
    if (!ok) return
    setBusyId(u.id)
    try {
      await authService.deleteUser(u.id)
      toast.success('Usuario eliminado')
      await load()
    } catch (err: any) {
      toast.error(err.message || 'No se pudo eliminar el usuario')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="ui-stack">
      {confirmDialog}
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: 'var(--navy)' }}>Usuarios</h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>Personas que entran al sistema, con su usuario, contraseña y rol.</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="outline-btn btn-sm" onClick={load} title="Actualizar" style={{ padding: '8px 12px' }}><RefreshCw style={{ width: 14, height: 14 }} /></button>
          <button type="button" className="primary-btn" onClick={() => setDialog({ user: null })}><Plus /> Nuevo usuario</button>
        </div>
      </div>

      {loading && !users.length ? <LoadingState message="Cargando usuarios…" /> : error ? <ErrorState message={error} onRetry={load} /> : (
        <div className="ui-card">
          <div className="ui-card-head">
            <h3>{counts.activos} {counts.activos === 1 ? 'usuario activo' : 'usuarios activos'}</h3>
            <span className="ui-subtle">{counts.admins} {counts.admins === 1 ? 'administrador' : 'administradores'}</span>
          </div>
          <div className="ui-card-body" style={{ overflowX: 'auto' }}>
            <table className="ui-table">
              <thead>
                <tr><th>Nombre completo</th><th>Usuario</th><th>Rol</th><th>Estado</th><th></th></tr>
              </thead>
              <tbody>
                {users.map(u => {
                  const isMe = String(u.id) === String(currentUser.id)
                  const inactive = u.estado !== 'Activo'
                  return (
                    <tr key={u.id} style={inactive ? { opacity: 0.55 } : undefined}>
                      <td>
                        <strong style={{ color: 'var(--navy)' }}>{u.nombre}</strong>
                        {isMe && <span className="ui-chip" style={{ marginLeft: 6 }}>Tú</span>}
                      </td>
                      <td style={{ fontFamily: 'monospace' }}>{u.username}</td>
                      <td><span className={`ui-chip ${u.rol === 'Administrador' ? 'ok' : ''}`}>{u.rol}</span></td>
                      <td>
                        {inactive
                          ? <span className="ui-chip">Inactivo</span>
                          : u.debeCambiarClave
                            ? <span className="ui-chip warn" title="Debe cambiar su contraseña al ingresar">Cambiará su contraseña</span>
                            : <span className="ui-chip ok"><ShieldCheck /> Activo</span>}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {busyId === u.id ? <Loader2 className="spinner-icon" style={{ width: 16, height: 16 }} /> : (
                          <>
                            <button type="button" className="ui-btn ghost" style={{ height: 30, padding: '0 8px' }} onClick={() => setDialog({ user: u })}>
                              <Pencil /> Editar
                            </button>
                            {!isMe && (
                              <button type="button" className="ui-btn ghost" style={{ height: 30, padding: '0 8px', color: inactive ? 'var(--ok)' : 'var(--bad)' }} onClick={() => toggleStatus(u)}>
                                {inactive ? <><UserCheck /> Activar</> : <><UserX /> Desactivar</>}
                              </button>
                            )}
                            {!isMe && (
                              <button type="button" className="ui-btn ghost" style={{ height: 30, padding: '0 8px', color: 'var(--bad)' }} onClick={() => removeUser(u)} title="Eliminar definitivamente">
                                <Trash2 /> Eliminar
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {dialog && (
        <UserFormDialog
          user={dialog.user}
          isMe={Boolean(dialog.user && String(dialog.user.id) === String(currentUser.id))}
          onClose={() => setDialog(null)}
          onSaved={() => { setDialog(null); load() }}
        />
      )}
    </div>
  )
}
