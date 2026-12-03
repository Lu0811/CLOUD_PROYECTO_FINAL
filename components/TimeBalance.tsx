'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Timer } from 'lucide-react'
import type { TimeBalance, TimesheetDay } from '@/services/attendanceService'

// Saldo de tiempo (sueldo fijo): solo informativo, no cambia el sueldo.
// Regla de diseño: solo se marca lo que no cuadra; los días al día quedan vacíos.

export const AMBER = { text: '#b45309', bg: '#fffbeb', border: '#fde68a' }
const GREEN = { text: '#15803d', bg: '#f0fdf4', border: '#bbf7d0' }
const GREY = { text: '#64748b', bg: '#f8fafc', border: '#e2e8f0' }

/** "1:05" a partir de minutos, sin signo. */
export function hm(minutes: number) {
  const m = Math.abs(Math.round(minutes))
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`
}

/** Celda "Diferencia" de un día. */
export function DayDiff({ tiempo }: { tiempo: TimesheetDay['tiempo'] }) {
  if (!tiempo) return null
  if (tiempo.tipo === 'SIN_SALIDA') {
    return <span title={tiempo.detalle} style={{ fontSize: 11, color: GREY.text, fontStyle: 'italic' }}>sin salida</span>
  }
  if (tiempo.minutos < 0) {
    return (
      <span title={tiempo.detalle} style={{
        display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11.5, fontWeight: 800,
        color: AMBER.text, background: AMBER.bg, border: `1px solid ${AMBER.border}`, fontFamily: 'monospace', cursor: 'help'
      }}>
        {tiempo.tipo === 'FALTA' ? 'Falta' : `−${hm(tiempo.minutos)}`}
      </span>
    )
  }
  return (
    <span title={tiempo.detalle} style={{ fontSize: 11.5, fontWeight: 700, color: GREEN.text, fontFamily: 'monospace', cursor: 'help' }}>
      +{hm(tiempo.minutos)}
    </span>
  )
}

/** Total firmado (semana o mes): vacío si está al día. */
export function SumDiff({ minutes }: { minutes: number | null | undefined }) {
  if (minutes == null || minutes === 0) return <span style={{ color: '#8aa1b3' }}>—</span>
  const tone = minutes < 0 ? AMBER : GREEN
  return <span style={{ fontWeight: 800, fontFamily: 'monospace', fontSize: 12, color: tone.text }}>{minutes < 0 ? '−' : '+'}{hm(minutes)}</span>
}

function label(saldo: number) {
  if (saldo < 0) return { text: `Debe ${hm(saldo)} h`, tone: AMBER }
  if (saldo > 0) return { text: `${hm(saldo)} h a favor`, tone: GREEN }
  return { text: 'Al día', tone: GREY }
}

/** Etiqueta del saldo del mes, con el detalle desplegable. */
export function TimeBalanceChip({ tiempo, titulo }: { tiempo: TimeBalance; titulo: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const { text, tone } = label(tiempo.saldo)
  const rows: Array<[string, { dias: number; minutos: number }, boolean]> = [
    ['Tardanzas', tiempo.tardanzas, true],
    ['Salidas temprano', tiempo.salidas, true],
    ['Faltas', tiempo.faltas, true],
    ['Tiempo de más', tiempo.extra, false]
  ]

  return (
    <div ref={ref} style={{ position: 'relative' }} onClick={e => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        title="Saldo de tiempo según su horario (solo informativo, no cambia el sueldo)"
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1px 8px', borderRadius: 4, cursor: 'pointer',
          fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap', color: tone.text, background: tone.bg, border: `1px solid ${tone.border}`
        }}
      >
        <Timer style={{ width: 12, height: 12 }} /> Tiempo: {text}
        <ChevronDown style={{ width: 12, height: 12, transform: open ? 'rotate(180deg)' : 'none' }} />
      </button>
      {open && (
        <div style={{
          position: 'absolute', left: 0, top: 'calc(100% + 6px)', zIndex: 50, width: 300, maxWidth: 'calc(100vw - 24px)', background: '#fff',
          border: '1px solid #cbd5e1', borderRadius: 10, boxShadow: '0 12px 28px rgba(0,0,0,0.16)', padding: 14, cursor: 'default'
        }}>
          <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--navy)', textTransform: 'uppercase', marginBottom: 8 }}>
            {titulo}
          </div>
          {rows.map(([name, v, debt]) => (
            <div key={name} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '5px 0', borderBottom: '1px solid #f1f5f9', fontSize: 12.5, color: v.dias ? '#0f172a' : '#94a3b8' }}>
              <span>{name}</span>
              <span style={{ display: 'flex', gap: 12 }}>
                <span style={{ color: '#94a3b8' }}>{v.dias} {v.dias === 1 ? 'día' : 'días'}</span>
                <strong style={{ fontFamily: 'monospace', minWidth: 52, textAlign: 'right', color: v.dias ? (debt ? AMBER.text : GREEN.text) : '#94a3b8' }}>
                  {v.dias ? `${debt ? '−' : '+'}${hm(v.minutos)}` : '—'}
                </strong>
              </span>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0 0', fontSize: 12.5, fontWeight: 800 }}>
            <span>Saldo</span><SumDiff minutes={tiempo.saldo} />
          </div>
          {tiempo.sinSalida > 0 && (
            <div style={{ marginTop: 8, fontSize: 11.5, color: '#64748b' }}>
              {tiempo.sinSalida} {tiempo.sinSalida === 1 ? 'día sin hora de salida no se cuenta' : 'días sin hora de salida no se cuentan'} hasta completarlos.
            </div>
          )}
          <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: '#f8fafc', fontSize: 11.5, color: '#475569', lineHeight: 1.45 }}>
            Solo es referencial: <strong>no cambia el sueldo</strong>. Si se queda más tiempo otro día, se descuenta solo de lo que debe.
            El tiempo de más no se paga solo: si corresponde, agrégalo en Adicionales.
          </div>
        </div>
      )}
    </div>
  )
}
