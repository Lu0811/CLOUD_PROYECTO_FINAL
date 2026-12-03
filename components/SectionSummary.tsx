'use client'

import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Fingerprint, RefreshCw } from 'lucide-react'
import { summaryService, type SectionSummaryData, type SummaryCard } from '@/services/summaryService'

// Resumen de la sección que se ve antes de elegir trabajador. Cada número abre
// la lista de personas, y cada persona abre directamente su información.

export const SECTION_INFO: Record<string, { title: string; description: string }> = {
  pagos: { title: 'Tareo Personal', description: 'Revisa las horas de cada trabajador y verifica el cálculo antes de pagar. Aquí no se registra el pago.' },
  asistencia: { title: 'Asistencia', description: 'Entradas y salidas registradas por el reloj o cargadas desde Excel.' },
  gratificaciones: { title: 'Liquidación de Gratificación', description: 'Calcula y registra el pago de la gratificación de julio y de diciembre.' },
  'trabajos-extras': { title: 'Trabajos Extras', description: 'Trabajos adicionales realizados y los que faltan pagar.' },
  descuentos: { title: 'Descuentos', description: 'Adelantos y descuentos que se cobran en los próximos pagos.' },
  'resumen-pago': { title: 'Liquidación de Pago', description: 'Cierra el pago del período: sueldo u horas, más trabajos extras, menos descuentos.' }
}

const TONES: Record<SummaryCard['tone'], { accent: string; value: string; bg: string }> = {
  good: { accent: '#16a34a', value: '#15803d', bg: '#f0fdf4' },
  warn: { accent: '#d97706', value: '#b45309', bg: '#fffbeb' },
  info: { accent: '#0284c7', value: '#0369a1', bg: '#f0f9ff' },
  neutral: { accent: '#94a3b8', value: 'var(--navy)', bg: '#f8fafc' }
}

function ClockChip({ reloj }: { reloj: SectionSummaryData['reloj'] }) {
  if (!reloj) return null
  const mins = reloj.haceMinutos ?? 0
  const ago = mins < 1 ? 'hace un momento' : mins < 60 ? `hace ${mins} min` : mins < 1440 ? `hace ${Math.round(mins / 60)} h` : `hace ${Math.round(mins / 1440)} días`
  const state =
    reloj.estado === 'ERROR' ? { color: '#b91c1c', bg: '#fef2f2', border: '#fecaca', text: 'Reloj sin conexión' }
    : reloj.estado === 'SIN_SINCRONIZAR' ? { color: '#64748b', bg: '#f8fafc', border: '#e2e8f0', text: 'Reloj aún no sincronizado' }
    : mins > 10 ? { color: '#b45309', bg: '#fffbeb', border: '#fde68a', text: `Reloj sincronizado ${ago}` }
    : { color: '#15803d', bg: '#f0fdf4', border: '#bbf7d0', text: `Reloj sincronizado ${ago}` }
  return (
    <span title={reloj.mensaje || undefined} style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 999,
      fontSize: 12, fontWeight: 700, color: state.color, background: state.bg, border: `1px solid ${state.border}`, whiteSpace: 'nowrap'
    }}>
      <Fingerprint style={{ width: 14, height: 14 }} /> {state.text}
    </span>
  )
}

export function SectionHeading({ section, reloj, action }: { section: string; reloj?: SectionSummaryData['reloj']; action?: React.ReactNode }) {
  const info = SECTION_INFO[section]
  if (!info) return null
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: 'var(--navy)', letterSpacing: '-0.3px' }}>{info.title}</h1>
        <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>{info.description}</p>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {reloj !== undefined && <ClockChip reloj={reloj} />}
        {action}
      </div>
    </div>
  )
}

interface SectionSummaryProps {
  section: string
  onSelectWorker: (id: string) => void
  onLoaded?: (data: SectionSummaryData) => void
  /** Cambiarlo vuelve a cargar el resumen (p. ej. después de sincronizar el reloj). */
  refreshKey?: number
}

export function SectionSummary({ section, onSelectWorker, onLoaded, refreshKey = 0 }: SectionSummaryProps) {
  const [data, setData] = useState<SectionSummaryData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    summaryService.get(section)
      .then(d => {
        if (cancelled) return
        setData(d)
        onLoaded?.(d)
        // Abre de entrada la primera tarjeta con avisos, si la hay.
        setOpenKey(prev => prev ?? d.tarjetas.find(t => t.tone === 'warn' && t.people.length)?.key ?? null)
      })
      .catch(err => { if (!cancelled) setError(err.message || 'No se pudo cargar el resumen.') })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
    // onLoaded no se incluye: es un callback del padre y no debe repetir la carga.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, reloadTick, refreshKey])

  if (loading && !data) {
    return (
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }} aria-busy="true">
        {[0, 1, 2, 3].map(i => (
          <div key={i} style={{ height: 104, borderRadius: 12, background: 'linear-gradient(90deg, #f1f5f9, #f8fafc, #f1f5f9)', border: '1px solid #e2e8f0' }} />
        ))}
      </div>
    )
  }
  if (error) {
    return (
      <div style={{ padding: '14px 16px', borderRadius: 12, border: '1px solid #fecaca', background: '#fef2f2', color: '#991b1b', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <span>{error}</span>
        <button type="button" className="outline-btn" onClick={() => setReloadTick(t => t + 1)}><RefreshCw style={{ width: 14, height: 14 }} /> Reintentar</button>
      </div>
    )
  }
  if (!data) return null

  const openCard = data.tarjetas.find(t => t.key === openKey)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        {data.tarjetas.map(t => {
          const tone = TONES[t.tone]
          const clickable = t.people.length > 0
          const isOpen = openKey === t.key
          return (
            <button
              key={t.key}
              type="button"
              disabled={!clickable}
              onClick={() => setOpenKey(isOpen ? null : t.key)}
              aria-expanded={clickable ? isOpen : undefined}
              style={{
                textAlign: 'left',
                background: isOpen ? tone.bg : '#ffffff',
                // Bordes por lado (no mezclar "border" con "borderLeft": React lo marca como error al cambiar).
                borderTop: `1px solid ${isOpen ? tone.accent : '#e2e8f0'}`,
                borderRight: `1px solid ${isOpen ? tone.accent : '#e2e8f0'}`,
                borderBottom: `1px solid ${isOpen ? tone.accent : '#e2e8f0'}`,
                borderLeft: `4px solid ${tone.accent}`,
                borderRadius: 12,
                padding: '14px 16px',
                cursor: clickable ? 'pointer' : 'default',
                boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                color: 'inherit',
                font: 'inherit'
              }}
            >
              <span style={{ fontSize: 11, fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.4 }}>{t.label}</span>
              <span style={{ fontSize: 26, fontWeight: 800, color: tone.value, lineHeight: 1.1 }}>{t.value}</span>
              <span style={{ fontSize: 12, color: '#64748b', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <span>{t.hint}</span>
                {clickable && (isOpen ? <ChevronDown style={{ width: 14, height: 14, flexShrink: 0 }} /> : <ChevronRight style={{ width: 14, height: 14, flexShrink: 0 }} />)}
              </span>
            </button>
          )
        })}
      </div>

      {openCard && openCard.people.length > 0 && (
        <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden' }}>
          <div style={{ padding: '10px 16px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: 12.5, fontWeight: 800, color: 'var(--navy)' }}>
            {openCard.label} ({openCard.people.length}) · <span style={{ fontWeight: 600, color: '#64748b' }}>haz clic en una persona para ver su información</span>
          </div>
          <div style={{ maxHeight: 320, overflowY: 'auto' }}>
            {openCard.people.map((p, i) => (
              <button
                key={`${p.id}-${i}`}
                type="button"
                onClick={() => onSelectWorker(p.id)}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                  padding: '10px 16px', background: '#ffffff', border: 'none', borderBottom: '1px solid #f1f5f9',
                  cursor: 'pointer', textAlign: 'left', font: 'inherit'
                }}
                onMouseEnter={e => { e.currentTarget.style.background = '#f8fafc' }}
                onMouseLeave={e => { e.currentTarget.style.background = '#ffffff' }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <span style={{ width: 30, height: 30, borderRadius: 8, background: '#eaf0f7', color: 'var(--navy)', display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 800, flexShrink: 0 }}>
                    {p.nombre.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nombre}</span>
                </span>
                <span style={{ fontSize: 12, color: '#64748b', display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  {p.detalle}
                  <ChevronRight style={{ width: 14, height: 14 }} />
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
