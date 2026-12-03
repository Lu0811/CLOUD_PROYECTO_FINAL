'use client'

import { Plus, Trash2, AlertTriangle } from 'lucide-react'
import { WEEKDAYS, WEEKDAY_LABELS, WEEKDAY_SHORT, type Weekday } from '@/services/payrollService'

/** Grupo en edición: la tarifa es texto para permitir escribir libremente. */
export interface RateGroupDraft {
  dias: Weekday[]
  tarifa: string
}

export const PRESET_SINGLE = (tarifa = ''): RateGroupDraft[] => [{ dias: [...WEEKDAYS], tarifa }]
export const PRESET_WEEKEND = (base = ''): RateGroupDraft[] => [
  { dias: ['LUN', 'MAR', 'MIE', 'JUE', 'VIE'], tarifa: base },
  { dias: ['SAB'], tarifa: '' },
  { dias: ['DOM'], tarifa: '' }
]

/** Devuelve el primer problema encontrado, o null si los grupos son válidos. */
export function validateRateGroups(groups: RateGroupDraft[]): string | null {
  if (groups.length === 0) return 'Agrega al menos un grupo de días.'
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i]
    if (g.dias.length === 0) return `El grupo ${i + 1} no tiene días. Selecciona días o elimínalo.`
    const value = Number(g.tarifa)
    if (g.tarifa.trim() === '' || !Number.isFinite(value) || value <= 0) return `Indica una tarifa mayor que 0 en el grupo ${i + 1}.`
    if (!/^\d+(\.\d{1,2})?$/.test(g.tarifa.trim())) return `La tarifa del grupo ${i + 1} admite como máximo 2 decimales.`
  }
  const missing = WEEKDAYS.filter(d => !groups.some(g => g.dias.includes(d)))
  if (missing.length) return `Falta asignar: ${missing.map(d => WEEKDAY_LABELS[d]).join(', ')}.`
  return null
}

export function toRateGroupInput(groups: RateGroupDraft[]) {
  return groups.map(g => ({ dias: WEEKDAYS.filter(d => g.dias.includes(d)), tarifa: Number(g.tarifa) }))
}

interface RateGroupsEditorProps {
  value: RateGroupDraft[]
  onChange: (groups: RateGroupDraft[]) => void
  disabled?: boolean
}

export function RateGroupsEditor({ value, onChange, disabled }: RateGroupsEditorProps) {
  const ownerOf = (day: Weekday) => value.findIndex(g => g.dias.includes(day))
  const missing = WEEKDAYS.filter(d => ownerOf(d) === -1)

  const toggleDay = (groupIndex: number, day: Weekday) => {
    const owner = ownerOf(day)
    onChange(value.map((g, i) => {
      if (i === groupIndex) {
        return owner === groupIndex
          ? { ...g, dias: g.dias.filter(d => d !== day) }
          : { ...g, dias: WEEKDAYS.filter(d => g.dias.includes(d) || d === day) }
      }
      // Un día solo puede estar en un grupo: si estaba en otro, se mueve.
      return i === owner ? { ...g, dias: g.dias.filter(d => d !== day) } : g
    }))
  }

  const setRate = (groupIndex: number, tarifa: string) => {
    onChange(value.map((g, i) => (i === groupIndex ? { ...g, tarifa: tarifa.replace(',', '.') } : g)))
  }

  const addGroup = () => onChange([...value, { dias: [], tarifa: '' }])
  const removeGroup = (groupIndex: number) => onChange(value.filter((_, i) => i !== groupIndex))

  return (
    <div className="rate-groups">
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span className="ui-subtle">Atajos:</span>
        <button type="button" className="ui-btn ghost" disabled={disabled} onClick={() => onChange(PRESET_SINGLE(value[0]?.tarifa || ''))}>
          Misma tarifa todos los días
        </button>
        <button type="button" className="ui-btn ghost" disabled={disabled} onClick={() => onChange(PRESET_WEEKEND(value[0]?.tarifa || ''))}>
          Lun–Vie, sábado y domingo
        </button>
      </div>

      {value.map((group, groupIndex) => (
        <div className="rate-group" key={groupIndex}>
          <div>
            <span className="ui-label">Grupo {groupIndex + 1}: días con la misma tarifa</span>
            <div className="day-chips" role="group" aria-label={`Días del grupo ${groupIndex + 1}`}>
              {WEEKDAYS.map(day => {
                const owner = ownerOf(day)
                const pressed = owner === groupIndex
                const taken = owner !== -1 && !pressed
                return (
                  <button
                    key={day}
                    type="button"
                    className={`day-chip${taken ? ' taken' : ''}`}
                    aria-pressed={pressed}
                    disabled={disabled}
                    title={taken ? `${WEEKDAY_LABELS[day]} está en el grupo ${owner + 1}. Pulsa para moverlo aquí.` : WEEKDAY_LABELS[day]}
                    onClick={() => toggleDay(groupIndex, day)}
                  >
                    {WEEKDAY_SHORT[day]}
                  </button>
                )
              })}
            </div>
          </div>
          <div>
            <label className="ui-label" htmlFor={`rate-${groupIndex}`}>Tarifa por hora</label>
            <div className="rate-input">
              <span>S/</span>
              <input
                id={`rate-${groupIndex}`}
                className="ui-input"
                inputMode="decimal"
                placeholder="0.00"
                value={group.tarifa}
                disabled={disabled}
                onChange={e => setRate(groupIndex, e.target.value)}
              />
            </div>
          </div>
          <button
            type="button"
            className="ui-btn ghost"
            style={{ padding: 0, width: 32, alignSelf: 'end' }}
            disabled={disabled || value.length === 1}
            onClick={() => removeGroup(groupIndex)}
            aria-label={`Eliminar grupo ${groupIndex + 1}`}
            title="Eliminar grupo"
          >
            <Trash2 />
          </button>
        </div>
      ))}

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="ui-btn" disabled={disabled || value.length >= 7} onClick={addGroup}>
          <Plus /> Agregar grupo
        </button>
        {missing.length > 0 ? (
          <span className="ui-chip warn"><AlertTriangle /> Sin tarifa: {missing.map(d => WEEKDAY_SHORT[d]).join(', ')}</span>
        ) : (
          <span className="ui-chip ok">Los 7 días tienen tarifa</span>
        )}
      </div>
    </div>
  )
}
