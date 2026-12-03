'use client'

import { useEffect, useRef, useState } from 'react'
import { Fingerprint } from 'lucide-react'
import { useToast } from './Toast'

// Atajo oculto: mantener presionada la tecla M abre "Relojes de asistencia".
// No se activa mientras se escribe en un campo, ni con Ctrl/Alt.

const HOLD_MS = 2000
const SHOW_AFTER_MS = 300 // la barra solo aparece si se mantiene (no al escribir una "m")

function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

export function ClockShortcut({ isAdmin, onOpen }: { isAdmin: boolean; onOpen: () => void }) {
  const toast = useToast()
  const [progress, setProgress] = useState<number | null>(null)
  const startRef = useRef<number | null>(null)
  const frameRef = useRef<number | null>(null)
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const toastRef = useRef(toast)
  toastRef.current = toast

  useEffect(() => {
    const cancel = () => {
      startRef.current = null
      if (frameRef.current) cancelAnimationFrame(frameRef.current)
      frameRef.current = null
      setProgress(null)
    }
    const tick = () => {
      if (startRef.current == null) return
      const elapsed = performance.now() - startRef.current
      if (elapsed >= HOLD_MS) {
        cancel()
        if (isAdmin) onOpenRef.current()
        else toastRef.current.warning('Solo el administrador puede abrir la configuración de relojes.')
        return
      }
      setProgress(elapsed >= SHOW_AFTER_MS ? elapsed / HOLD_MS : null)
      frameRef.current = requestAnimationFrame(tick)
    }
    const onDown = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'm' || e.ctrlKey || e.altKey || e.metaKey || isTyping(e.target)) return
      if (startRef.current != null) return // repetición automática de la tecla mientras se mantiene
      startRef.current = performance.now()
      frameRef.current = requestAnimationFrame(tick)
    }
    const onUp = (e: KeyboardEvent) => { if (e.key.toLowerCase() === 'm') cancel() }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', cancel)
      cancel()
    }
  }, [isAdmin])

  if (progress == null) return null
  return (
    <div role="status" style={{
      position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 9800,
      background: '#102f50', color: '#fff', borderRadius: 12, padding: '10px 16px', minWidth: 260,
      boxShadow: '0 12px 30px rgba(0,0,0,0.25)', display: 'flex', flexDirection: 'column', gap: 8
    }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700 }}>
        <Fingerprint style={{ width: 16, height: 16, color: '#60c8e9' }} /> Mantén presionada la M para abrir los relojes…
      </span>
      <div style={{ height: 4, borderRadius: 4, background: 'rgba(255,255,255,0.2)', overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(100, progress * 100)}%`, height: '100%', background: '#60c8e9' }} />
      </div>
    </div>
  )
}
