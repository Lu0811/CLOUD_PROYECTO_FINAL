'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, HelpCircle, X } from 'lucide-react'

// Ventana de confirmación con el diseño del sistema (reemplaza a window.confirm).
// Uso:
//   const [confirm, confirmDialog] = useConfirm()
//   if (!(await confirm({ title: '¿Confirmar el pago?', ... }))) return
//   ...y renderizar {confirmDialog} en el componente.

export interface ConfirmOptions {
  title: string
  /** Texto principal (opcional). */
  message?: React.ReactNode
  /** Filas "concepto → valor" (p. ej. período, bruto, descuento). */
  details?: Array<{ label: string; value: React.ReactNode; strong?: boolean }>
  /** Aviso destacado abajo (p. ej. "No se podrá modificar"). */
  warning?: React.ReactNode
  confirmText?: string
  cancelText?: string
  /** danger = acción que borra o desactiva (botón rojo). */
  tone?: 'primary' | 'danger'
  /** Pide un motivo obligatorio (p. ej. al anular). */
  reason?: { label: string; placeholder?: string; minLength?: number }
}

type Pending = ConfirmOptions & { resolve: (ok: boolean, reason?: string) => void }

/**
 * confirm(options) → true/false.
 * askReason(options) → el motivo escrito, o null si se canceló (options.reason es obligatorio).
 */
export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, React.ReactNode, (options: ConfirmOptions & { reason: NonNullable<ConfirmOptions['reason']> }) => Promise<string | null>] {
  const [pending, setPending] = useState<Pending | null>(null)

  const confirm = useCallback((options: ConfirmOptions) => new Promise<boolean>(resolve => {
    setPending({ ...options, resolve: ok => resolve(ok) })
  }), [])
  const askReason = useCallback((options: ConfirmOptions & { reason: NonNullable<ConfirmOptions['reason']> }) => new Promise<string | null>(resolve => {
    setPending({ ...options, resolve: (ok, reason) => resolve(ok ? (reason ?? '') : null) })
  }), [])

  const close = (ok: boolean, reason?: string) => {
    pending?.resolve(ok, reason)
    setPending(null)
  }

  return [confirm, pending ? <ConfirmDialog options={pending} onClose={close} /> : null, askReason]
}

function ConfirmDialog({ options, onClose }: { options: ConfirmOptions; onClose: (ok: boolean, reason?: string) => void }) {
  const confirmRef = useRef<HTMLButtonElement>(null)
  const reasonRef = useRef<HTMLTextAreaElement>(null)
  const [reason, setReason] = useState('')
  const minLength = options.reason?.minLength ?? 5
  const reasonOk = !options.reason || reason.trim().length >= minLength
  const danger = options.tone === 'danger'
  const accent = danger ? '#b91c1c' : 'var(--navy)'

  useEffect(() => { (options.reason ? reasonRef.current : confirmRef.current)?.focus() }, [options.reason])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-overlay" style={{ zIndex: 9500 }} onMouseDown={e => { if (e.target === e.currentTarget) onClose(false) }}>
      <div className="modal-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" style={{ maxWidth: 460 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '20px 22px 6px' }}>
          <div style={{
            width: 40, height: 40, borderRadius: 10, flexShrink: 0, display: 'grid', placeItems: 'center',
            background: danger ? '#fef2f2' : '#eaf2f8', color: accent
          }}>
            {danger ? <AlertTriangle style={{ width: 20, height: 20 }} /> : <HelpCircle style={{ width: 20, height: 20 }} />}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 id="confirm-title" style={{ margin: '2px 0 0', fontSize: 16, fontWeight: 800, color: 'var(--navy)' }}>{options.title}</h3>
            {options.message && <div style={{ marginTop: 6, fontSize: 13, color: '#475569', lineHeight: 1.5 }}>{options.message}</div>}
          </div>
          <button type="button" onClick={() => onClose(false)} aria-label="Cerrar"
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 2, display: 'grid' }}>
            <X style={{ width: 18, height: 18 }} />
          </button>
        </div>

        {options.details && options.details.length > 0 && (
          <div style={{ margin: '12px 22px 0', border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden' }}>
            {options.details.map((d, i) => (
              <div key={i} style={{
                display: 'flex', justifyContent: 'space-between', gap: 12, padding: d.strong ? '11px 14px' : '8px 14px',
                fontSize: d.strong ? 14 : 13, background: d.strong ? '#f8fafc' : '#fff',
                borderTop: i ? '1px solid #f1f5f9' : 'none', color: d.strong ? 'var(--navy)' : '#334155'
              }}>
                <span style={{ fontWeight: d.strong ? 800 : 600, color: d.strong ? 'var(--navy)' : '#64748b' }}>{d.label}</span>
                <span style={{ fontWeight: d.strong ? 900 : 700, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{d.value}</span>
              </div>
            ))}
          </div>
        )}

        {options.warning && (
          <div style={{
            margin: '12px 22px 0', padding: '9px 12px', borderRadius: 8, fontSize: 12.5, lineHeight: 1.45, display: 'flex', gap: 8,
            background: danger ? '#fef2f2' : '#fffbeb', color: danger ? '#991b1b' : '#92400e', border: `1px solid ${danger ? '#fecaca' : '#fde68a'}`
          }}>
            <AlertTriangle style={{ width: 15, height: 15, flexShrink: 0, marginTop: 1 }} />
            <span>{options.warning}</span>
          </div>
        )}

        {options.reason && (
          <div style={{ margin: '14px 22px 0' }}>
            <label htmlFor="confirm-reason" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--navy)', marginBottom: 5 }}>
              {options.reason.label} <span style={{ color: '#b91c1c' }}>*</span>
            </label>
            <textarea
              id="confirm-reason"
              ref={reasonRef}
              rows={2}
              maxLength={255}
              value={reason}
              placeholder={options.reason.placeholder}
              onChange={e => setReason(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 8, border: '1.5px solid #cbd5e1', fontSize: 13, resize: 'vertical', fontFamily: 'inherit' }}
            />
            {!reasonOk && reason.length > 0 && (
              <small style={{ color: '#b91c1c', fontSize: 11.5 }}>Escribe al menos {minLength} caracteres.</small>
            )}
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '18px 22px 20px' }}>
          <button type="button" className="ui-btn" onClick={() => onClose(false)}>{options.cancelText || 'Cancelar'}</button>
          <button ref={confirmRef} type="button" className="ui-btn primary" disabled={!reasonOk} onClick={() => onClose(true, reason.trim())}
            style={danger ? { background: '#b91c1c', borderColor: '#b91c1c' } : undefined}>
            <CheckCircle2 /> {options.confirmText || 'Confirmar'}
          </button>
        </div>
      </div>
    </div>
  )
}
