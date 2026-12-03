'use client'

import { Copy, Moon } from 'lucide-react'

// Editor del horario fijo semanal (trabajadores con sueldo fijo): un renglón por día,
// con casilla "trabaja" y horas de entrada y salida. Si la salida es menor que la
// entrada, el turno termina al día siguiente (turno de noche).

export const DAYS = [
  { code: 'LUN', label: 'Lunes' },
  { code: 'MAR', label: 'Martes' },
  { code: 'MIE', label: 'Miércoles' },
  { code: 'JUE', label: 'Jueves' },
  { code: 'VIE', label: 'Viernes' },
  { code: 'SAB', label: 'Sábado' },
  { code: 'DOM', label: 'Domingo' }
] as const

export interface ScheduleDay { dia: string; trabaja: boolean; entrada: string; salida: string }

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
const spanMinutes = (d: ScheduleDay) => (toMin(d.salida) - toMin(d.entrada) + 1440) % 1440
const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`

/** Lunes a viernes 08:00–16:00 (punto de partida habitual). */
export const defaultSchedule = (): ScheduleDay[] =>
  DAYS.map(d => ({ dia: d.code, trabaja: !['SAB', 'DOM'].includes(d.code), entrada: '08:00', salida: '16:00' }))

/** Del horario guardado ([{dia, entrada, salida}]) a los 7 renglones del editor. */
export function fromSchedule(dias: Array<{ dia: string; entrada: string; salida: string }>): ScheduleDay[] {
  const base = dias[0] || { entrada: '08:00', salida: '16:00' }
  return DAYS.map(d => {
    const found = dias.find(x => x.dia === d.code)
    return found ? { dia: d.code, trabaja: true, entrada: found.entrada, salida: found.salida } : { dia: d.code, trabaja: false, entrada: base.entrada, salida: base.salida }
  })
}

/** De los renglones del editor a lo que se envía al servidor (solo los días que trabaja). */
export const toScheduleInput = (days: ScheduleDay[]) =>
  days.filter(d => d.trabaja).map(d => ({ dia: d.dia, entrada: d.entrada, salida: d.salida }))

/** Primer problema del horario, o null si está bien. */
export function validateSchedule(days: ScheduleDay[]): string | null {
  for (const d of days.filter(x => x.trabaja)) {
    const label = DAYS.find(x => x.code === d.dia)?.label.toLowerCase()
    if (!/^\d{2}:\d{2}$/.test(d.entrada) || !/^\d{2}:\d{2}$/.test(d.salida)) return `Completa las horas del ${label}.`
    const m = spanMinutes(d)
    if (m === 0) return `El ${label} tiene la misma hora de entrada y salida.`
    if (m > 16 * 60) return `El turno del ${label} dura más de 16 horas: revisa las horas.`
  }
  return null
}

export function ScheduleEditor({ value, onChange, disabled }: { value: ScheduleDay[]; onChange: (v: ScheduleDay[]) => void; disabled?: boolean }) {
  const update = (i: number, patch: Partial<ScheduleDay>) => onChange(value.map((d, j) => (j === i ? { ...d, ...patch } : d)))
  const working = value.filter(d => d.trabaja)
  const weekly = working.reduce((a, d) => a + spanMinutes(d), 0)
  const first = working[0]

  const input: React.CSSProperties = { padding: '6px 8px', fontSize: 12.5, borderRadius: 6, border: '1px solid #cbd5e1', width: 96 }

  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden' }}>
      {value.map((d, i) => {
        const label = DAYS.find(x => x.code === d.dia)?.label
        const m = d.trabaja ? spanMinutes(d) : 0
        const night = d.trabaja && toMin(d.salida) < toMin(d.entrada)
        return (
          <div key={d.dia} style={{
            display: 'grid', gridTemplateColumns: '130px 1fr', alignItems: 'center', gap: 10, padding: '7px 12px',
            borderTop: i ? '1px solid #f1f5f9' : 'none', background: d.trabaja ? '#fff' : '#f8fafc'
          }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: d.trabaja ? 'var(--navy)' : '#94a3b8', textTransform: 'none', letterSpacing: 0, cursor: 'pointer' }}>
              <input type="checkbox" checked={d.trabaja} disabled={disabled} onChange={e => update(i, { trabaja: e.target.checked })} style={{ width: 15, height: 15, accentColor: 'var(--navy)' }} />
              {label}
            </label>
            {d.trabaja ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <input type="time" value={d.entrada} disabled={disabled} onChange={e => update(i, { entrada: e.target.value })} style={input} aria-label={`Entrada del ${label}`} />
                <span style={{ color: '#94a3b8', fontSize: 12 }}>a</span>
                <input type="time" value={d.salida} disabled={disabled} onChange={e => update(i, { salida: e.target.value })} style={input} aria-label={`Salida del ${label}`} />
                <span style={{ fontSize: 11.5, color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {m ? `${hm(m)} h` : ''}
                  {night && <><Moon style={{ width: 12, height: 12 }} /> termina al día siguiente</>}
                </span>
              </div>
            ) : (
              <span style={{ fontSize: 12, color: '#94a3b8' }}>Descanso</span>
            )}
          </div>
        )
      })}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 12px', background: '#f8fafc', borderTop: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: '#475569' }}>
          {working.length ? <><strong>{working.length}</strong> {working.length === 1 ? 'día' : 'días'} · <strong>{hm(weekly)} h</strong> por semana</> : 'Sin días de trabajo: no se calculará saldo de tiempo'}
        </span>
        {first && working.length > 1 && (
          <button type="button" className="ui-btn ghost" disabled={disabled} style={{ height: 28, padding: '0 8px', fontSize: 12 }}
            onClick={() => onChange(value.map(d => (d.trabaja ? { ...d, entrada: first.entrada, salida: first.salida } : d)))}
            title={`Poner ${first.entrada} a ${first.salida} en todos los días marcados`}>
            <Copy /> Mismo horario en todos los días
          </button>
        )}
      </div>
    </div>
  )
}
