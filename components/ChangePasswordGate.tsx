'use client'

import { useState } from 'react'
import { KeyRound, Loader2, LogOut } from 'lucide-react'
import { authService, type User } from '@/services/authService'

// Primer ingreso (o contraseña restablecida): antes de usar el sistema, la persona
// cambia la contraseña temporal por una propia. Así nadie más la conoce.

export function ChangePasswordGate({ user, onDone, onLogout }: { user: User; onDone: (u: User) => void; onLogout: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const problem =
    next && next.length < 8 ? 'La nueva contraseña debe tener al menos 8 caracteres.'
      : repeat && next !== repeat ? 'Las dos contraseñas nuevas no coinciden.'
        : next && next === current ? 'La nueva contraseña debe ser distinta de la temporal.'
          : null

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (problem || !current || !next || !repeat) return
    setSaving(true)
    setError(null)
    try {
      await authService.updateProfile({ password: next, currentPassword: current })
      const updated = { ...user, mustChangePassword: false }
      sessionStorage.setItem('rrhh_user', JSON.stringify(updated))
      onDone(updated)
    } catch (err: any) {
      setError(err.message || 'No se pudo cambiar la contraseña')
    } finally {
      setSaving(false)
    }
  }

  const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f4f7fa', padding: 18 }}>
      <form onSubmit={submit} style={{ width: '100%', maxWidth: 420, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 26, boxShadow: '0 12px 32px rgba(16,47,80,0.08)' }}>
        <div style={{ width: 44, height: 44, borderRadius: 12, background: '#eaf2f8', color: 'var(--navy)', display: 'grid', placeItems: 'center', marginBottom: 12 }}>
          <KeyRound style={{ width: 22, height: 22 }} />
        </div>
        <h1 style={{ margin: 0, fontSize: 20, color: 'var(--navy)' }}>Crea tu contraseña</h1>
        <p style={{ margin: '6px 0 18px', fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>
          Hola, <strong>{user.nombre}</strong>. Entraste con una contraseña temporal. Elige una propia para continuar: solo tú la sabrás.
        </p>

        <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)' }}>Contraseña temporal</label>
        <input type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} style={{ ...field, margin: '5px 0 12px' }} required autoFocus />
        <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)' }}>Nueva contraseña</label>
        <input type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} style={{ ...field, margin: '5px 0 12px' }} required />
        <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)' }}>Repite la nueva contraseña</label>
        <input type="password" autoComplete="new-password" value={repeat} onChange={e => setRepeat(e.target.value)} style={{ ...field, margin: '5px 0 6px' }} required />
        <small style={{ display: 'block', fontSize: 11.5, color: '#94a3b8', marginBottom: 10 }}>Mínimo 8 caracteres.</small>

        {(problem || error) && <div className="ui-alert bad" role="alert" style={{ marginBottom: 12 }}>{problem || error}</div>}

        <button type="submit" className="primary-btn" disabled={saving || Boolean(problem) || !current || !next || !repeat}
          style={{ width: '100%', justifyContent: 'center', padding: '11px 14px', fontSize: 13.5 }}>
          {saving && <Loader2 className="spinner-icon" />} Guardar y entrar
        </button>
        <button type="button" onClick={onLogout} style={{ marginTop: 10, width: '100%', background: 'none', border: 'none', color: '#64748b', fontSize: 12.5, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <LogOut style={{ width: 14, height: 14 }} /> Salir
        </button>
      </form>
    </div>
  )
}
