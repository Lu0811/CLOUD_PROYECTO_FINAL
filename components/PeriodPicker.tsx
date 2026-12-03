'use client'

import React, { useEffect, useRef, useState } from 'react'
import { CalendarDays, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Clock, LockKeyhole } from 'lucide-react'
import { formatDmy, formatMoney, type PayPeriod } from '@/services/payrollService'
import { MONTH_NAMES } from './MonthPicker'

// Selector de período de pago con el mismo diseño que el selector de meses:
// año con flechas y la lista de períodos con su estado (pagado, pendiente...).

const PANEL_WIDTH = 340
const YEARS_BACK = 2

const yearButtonStyle: React.CSSProperties = {
  width: 28, height: 28, display: 'grid', placeItems: 'center', borderRadius: 6,
  border: '1px solid #cbd5e1', background: '#f8fafc', color: 'var(--navy)'
}

/** "Noviembre 2026" para meses completos; "16/03 – 22/03" para semanas o períodos parciales. */
export function periodTitle(p: PayPeriod) {
  if (p.frecuencia === 'MENSUAL') return `${MONTH_NAMES[p.mes - 1].name} ${p.anio}`
  return `Semana ${formatDmy(p.inicio).slice(0, 5)} – ${formatDmy(p.fin).slice(0, 5)}`
}

const STATUS: Record<string, { text: string; color: string; bg: string; border: string; Icon: typeof Clock }> = {
  PAGADO: { text: 'Pagado', color: '#15803d', bg: '#f0fdf4', border: '#bbf7d0', Icon: CheckCircle2 },
  PENDIENTE: { text: 'Por pagar', color: '#b45309', bg: '#fffbeb', border: '#fde68a', Icon: Clock },
  BLOQUEADO: { text: 'Fechas ya pagadas', color: '#b91c1c', bg: '#fef2f2', border: '#fecaca', Icon: LockKeyhole },
  FUTURO: { text: 'Aún no empieza', color: '#94a3b8', bg: '#f8fafc', border: '#e2e8f0', Icon: LockKeyhole }
}

interface PeriodPickerProps {
  year: number
  periods: PayPeriod[]
  value: string
  loading?: boolean
  onYearChange: (year: number) => void
  onChange: (periodStart: string) => void
}

export function PeriodPicker({ year, periods, value, loading = false, onYearChange, onChange }: PeriodPickerProps) {
  const [currentYear] = useState(() => new Date().getFullYear())
  const [open, setOpen] = useState(false)
  const [align, setAlign] = useState<'left' | 'right'>('right')
  const ref = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    function handleKey(event: KeyboardEvent) { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [])

  // Al abrir, la lista se desplaza hasta el período elegido (útil con pagos semanales).
  useEffect(() => {
    if (open) listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [open])

  const selected = periods.find(p => p.inicio === value)
  const minYear = currentYear - YEARS_BACK

  const togglePanel = () => {
    if (!open && ref.current) {
      const rect = ref.current.getBoundingClientRect()
      const panelWidth = Math.min(PANEL_WIDTH, window.innerWidth - 24)
      setAlign(rect.right - panelWidth < 12 ? 'left' : 'right')
    }
    setOpen(!open)
  }

  const buttonText = loading ? 'Cargando…' : selected ? periodTitle(selected) : periods.length ? 'Elegir período' : `Sin períodos en ${year}`

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={togglePanel}
        aria-expanded={open}
        aria-haspopup="listbox"
        title="Elegir período de pago"
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 8, padding: '7px 14px', borderRadius: 8,
          border: '1.5px solid #cbd5e1', background: open ? '#102f50' : '#f8fafc', color: open ? '#ffffff' : 'var(--navy)',
          whiteSpace: 'nowrap', fontWeight: 700, fontSize: 12.5, cursor: 'pointer', transition: 'all 0.15s ease'
        }}
      >
        <CalendarDays style={{ width: 15, height: 15 }} />
        <span>{buttonText}</span>
        {selected?.estado && !loading && (
          <span style={{
            fontSize: 10.5, fontWeight: 800, padding: '1px 7px', borderRadius: 999,
            color: open ? '#ffffff' : STATUS[selected.estado].color,
            background: open ? 'rgba(255,255,255,0.15)' : STATUS[selected.estado].bg,
            border: `1px solid ${open ? 'rgba(255,255,255,0.3)' : STATUS[selected.estado].border}`
          }}>
            {STATUS[selected.estado].text}
          </span>
        )}
        <ChevronDown style={{ width: 14, height: 14, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s ease' }} />
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', ...(align === 'right' ? { right: 0 } : { left: 0 }),
          background: '#ffffff', border: '1.5px solid #cbd5e1', borderRadius: 10, boxShadow: '0 12px 32px rgba(0,0,0,0.18)',
          padding: 14, zIndex: 9999, width: PANEL_WIDTH, maxWidth: 'calc(100vw - 24px)', boxSizing: 'border-box'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, borderBottom: '1px solid #f1f5f9', paddingBottom: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--navy)', textTransform: 'uppercase' }}>Período de pago</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                onClick={() => onYearChange(year - 1)}
                disabled={year <= minYear}
                aria-label="Año anterior"
                style={{ ...yearButtonStyle, opacity: year <= minYear ? 0.35 : 1, cursor: year <= minYear ? 'not-allowed' : 'pointer' }}
              >
                <ChevronLeft style={{ width: 14, height: 14 }} />
              </button>
              <strong style={{ fontSize: 14, color: 'var(--navy)', minWidth: 44, textAlign: 'center' }}>{year}</strong>
              <button
                type="button"
                onClick={() => onYearChange(year + 1)}
                disabled={year >= currentYear}
                aria-label="Año siguiente"
                title={year >= currentYear ? 'No se pueden ver años futuros' : undefined}
                style={{ ...yearButtonStyle, opacity: year >= currentYear ? 0.35 : 1, cursor: year >= currentYear ? 'not-allowed' : 'pointer' }}
              >
                <ChevronRight style={{ width: 14, height: 14 }} />
              </button>
            </div>
          </div>

          <div ref={listRef} role="listbox" aria-label="Períodos" style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 320, overflowY: 'auto' }}>
            {loading && <div style={{ padding: 12, fontSize: 12.5, color: '#64748b', textAlign: 'center' }}>Cargando períodos…</div>}
            {!loading && periods.length === 0 && (
              <div style={{ padding: 12, fontSize: 12.5, color: '#64748b', textAlign: 'center' }}>No hay períodos de pago en {year}.</div>
            )}
            {!loading && [...periods].reverse().map(p => {
              const isSelected = p.inicio === value
              const isFuture = p.estado === 'FUTURO'
              const st = STATUS[p.estado || 'PENDIENTE']
              return (
                <button
                  key={p.inicio}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  disabled={isFuture}
                  title={isFuture ? 'Este período todavía no empieza' : undefined}
                  onClick={() => { onChange(p.inicio); setOpen(false) }}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%',
                    padding: '8px 10px', borderRadius: 8, textAlign: 'left', font: 'inherit',
                    border: isSelected ? '1.5px solid var(--navy)' : p.actual ? '1.5px dashed #60c8e9' : '1px solid #e2e8f0',
                    background: isFuture ? '#f8fafc' : isSelected ? '#eaf2f8' : '#ffffff',
                    cursor: isFuture ? 'not-allowed' : 'pointer'
                  }}
                >
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 800, color: isFuture ? '#cbd5e1' : 'var(--navy)' }}>
                      {periodTitle(p)}
                      {p.actual && <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 700, color: '#0284c7' }}>· actual</span>}
                    </span>
                    <span style={{ fontSize: 11, color: isFuture ? '#cbd5e1' : '#64748b' }}>
                      {formatDmy(p.inicio)} al {formatDmy(p.fin)}{p.parcial ? ' · parcial' : ''}
                    </span>
                  </span>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0, fontSize: 10.5, fontWeight: 800,
                    padding: '2px 8px', borderRadius: 999, color: st.color, background: st.bg, border: `1px solid ${st.border}`
                  }}>
                    <st.Icon style={{ width: 11, height: 11 }} />
                    {p.estado === 'PAGADO' && p.total != null ? formatMoney(p.total) : st.text}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
