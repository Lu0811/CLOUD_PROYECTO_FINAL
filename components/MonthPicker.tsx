'use client'

import React, { useEffect, useRef, useState } from 'react'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CheckSquare, Square, LockKeyhole } from 'lucide-react'

// Selector de meses compartido (Tareo Personal, Asistencia...): por defecto el mes
// actual, se pueden agregar meses anteriores y los meses futuros están bloqueados.

export const MONTH_NAMES = [
  { num: 1, name: 'Enero', short: 'Ene' },
  { num: 2, name: 'Febrero', short: 'Feb' },
  { num: 3, name: 'Marzo', short: 'Mar' },
  { num: 4, name: 'Abril', short: 'Abr' },
  { num: 5, name: 'Mayo', short: 'May' },
  { num: 6, name: 'Junio', short: 'Jun' },
  { num: 7, name: 'Julio', short: 'Jul' },
  { num: 8, name: 'Agosto', short: 'Ago' },
  { num: 9, name: 'Setiembre', short: 'Set' },
  { num: 10, name: 'Octubre', short: 'Oct' },
  { num: 11, name: 'Noviembre', short: 'Nov' },
  { num: 12, name: 'Diciembre', short: 'Dic' }
]

/** Año y mes actuales (según la PC donde se abre la página). */
export function currentYearMonth() {
  const today = new Date()
  return { year: today.getFullYear(), month: today.getMonth() + 1 }
}

const PANEL_WIDTH = 320
const YEARS_BACK = 5

const yearButtonStyle: React.CSSProperties = {
  width: 28,
  height: 28,
  display: 'grid',
  placeItems: 'center',
  borderRadius: 6,
  border: '1px solid #cbd5e1',
  background: '#f8fafc',
  color: 'var(--navy)'
}

interface MonthPickerProps {
  year: number
  months: number[]
  onChange: (year: number, months: number[]) => void
}

export function MonthPicker({ year, months, onChange }: MonthPickerProps) {
  const [{ year: currentYear, month: currentMonth }] = useState(currentYearMonth)
  const [open, setOpen] = useState(false)
  const [align, setAlign] = useState<'left' | 'right'>('right')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Último mes que se puede elegir en el año visible (los futuros quedan bloqueados).
  const lastSelectableMonth = year < currentYear ? 12 : currentMonth
  const isFutureMonth = (monthNum: number) => monthNum > lastSelectableMonth
  const minYear = currentYear - YEARS_BACK

  const changeYear = (newYear: number) => {
    if (newYear > currentYear || newYear < minYear) return
    // Al cambiar de año se muestra su último mes disponible.
    onChange(newYear, [newYear < currentYear ? 12 : currentMonth])
  }

  const toggleMonth = (monthNum: number) => {
    if (isFutureMonth(monthNum)) return
    if (months.includes(monthNum)) {
      if (months.length === 1) return // Mantener al menos un mes seleccionado
      onChange(year, months.filter(m => m !== monthNum))
    } else {
      onChange(year, [...months, monthNum].sort((a, b) => a - b))
    }
  }

  const isAllSelected = months.length === lastSelectableMonth
  const toggleAll = () => {
    onChange(year, isAllSelected ? [lastSelectableMonth] : Array.from({ length: lastSelectableMonth }, (_, i) => i + 1))
  }

  const togglePanel = () => {
    if (!open && ref.current) {
      // El panel se abre hacia donde haya espacio, para no salirse de la pantalla.
      const rect = ref.current.getBoundingClientRect()
      const panelWidth = Math.min(PANEL_WIDTH, window.innerWidth - 24)
      setAlign(rect.right - panelWidth < 12 ? 'left' : 'right')
    }
    setOpen(!open)
  }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={togglePanel}
        aria-expanded={open}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 7,
          padding: '7px 14px',
          borderRadius: 8,
          border: '1.5px solid #cbd5e1',
          background: open ? '#102f50' : '#f8fafc',
          color: open ? '#ffffff' : 'var(--navy)',
          whiteSpace: 'nowrap',
          fontWeight: 700,
          fontSize: 12.5,
          cursor: 'pointer',
          transition: 'all 0.15s ease'
        }}
        title="Elegir meses"
      >
        <CalendarDays style={{ width: 15, height: 15 }} />
        <span>
          {/* Texto corto y de ancho estable: el detalle está en el panel */}
          {months.length === 1 ? `${MONTH_NAMES[months[0] - 1].name} ${year}` : `${months.length} meses · ${year}`}
        </span>
        <ChevronDown style={{ width: 14, height: 14, transform: open ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s ease' }} />
      </button>

      {open && (
        <div style={{
          position: 'absolute',
          top: 'calc(100% + 6px)',
          ...(align === 'right' ? { right: 0 } : { left: 0 }),
          background: '#ffffff',
          border: '1.5px solid #cbd5e1',
          borderRadius: 10,
          boxShadow: '0 12px 32px rgba(0,0,0,0.18)',
          padding: '14px',
          zIndex: 9999,
          width: PANEL_WIDTH,
          maxWidth: 'calc(100vw - 24px)',
          boxSizing: 'border-box'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, borderBottom: '1px solid #f1f5f9', paddingBottom: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--navy)', textTransform: 'uppercase' }}>
              Seleccionar Meses:
            </span>
            <button
              type="button"
              onClick={toggleAll}
              style={{
                background: isAllSelected ? 'var(--navy)' : '#f1f5f9',
                color: isAllSelected ? '#ffffff' : 'var(--navy)',
                border: '1px solid #cbd5e1',
                borderRadius: 4,
                padding: '3px 8px',
                fontSize: 10.5,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4
              }}
            >
              {isAllSelected ? <CheckSquare style={{ width: 12, height: 12 }} /> : <Square style={{ width: 12, height: 12 }} />}
              {isAllSelected ? 'Desmarcar' : 'Todos'}
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 10 }}>
            <button
              type="button"
              onClick={() => changeYear(year - 1)}
              disabled={year <= minYear}
              aria-label="Año anterior"
              style={{ ...yearButtonStyle, opacity: year <= minYear ? 0.35 : 1, cursor: year <= minYear ? 'not-allowed' : 'pointer' }}
            >
              <ChevronLeft style={{ width: 14, height: 14 }} />
            </button>
            <strong style={{ fontSize: 14, color: 'var(--navy)', minWidth: 48, textAlign: 'center' }}>{year}</strong>
            <button
              type="button"
              onClick={() => changeYear(year + 1)}
              disabled={year >= currentYear}
              aria-label="Año siguiente"
              title={year >= currentYear ? 'No se pueden ver años futuros' : undefined}
              style={{ ...yearButtonStyle, opacity: year >= currentYear ? 0.35 : 1, cursor: year >= currentYear ? 'not-allowed' : 'pointer' }}
            >
              <ChevronRight style={{ width: 14, height: 14 }} />
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {MONTH_NAMES.map(m => {
              const isChecked = months.includes(m.num)
              const isFuture = isFutureMonth(m.num)
              const isCurrent = year === currentYear && m.num === currentMonth
              return (
                <label
                  key={m.num}
                  onClick={e => {
                    e.preventDefault()
                    toggleMonth(m.num)
                  }}
                  title={isFuture ? 'Mes futuro: todavía no tiene marcaciones' : isCurrent ? 'Mes actual' : undefined}
                  aria-disabled={isFuture}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: isChecked ? '1.5px solid var(--navy)' : isCurrent ? '1.5px dashed #60c8e9' : '1px solid #e2e8f0',
                    background: isFuture ? '#f8fafc' : isChecked ? '#eaf2f8' : '#ffffff',
                    color: isFuture ? '#cbd5e1' : isChecked ? 'var(--navy)' : '#64748b',
                    fontWeight: isChecked ? 800 : 600,
                    fontSize: 11.5,
                    cursor: isFuture ? 'not-allowed' : 'pointer',
                    userSelect: 'none'
                  }}
                >
                  {isFuture ? (
                    <LockKeyhole style={{ width: 13, height: 13, flexShrink: 0 }} />
                  ) : (
                    <input
                      type="checkbox"
                      checked={isChecked}
                      readOnly
                      tabIndex={-1}
                      style={{ accentColor: 'var(--navy)', width: 13, height: 13, cursor: 'pointer' }}
                    />
                  )}
                  <span>{m.name}</span>
                </label>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
