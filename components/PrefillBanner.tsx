'use client'

import { ArrowLeft, Lightbulb } from 'lucide-react'

/** Aviso de "datos sugeridos": el formulario se llenó desde otra pantalla y aún no se guarda. */
export function PrefillBanner({ motivo, onBack, backLabel = 'Volver a Liquidación de Pago' }: { motivo: string; onBack?: () => void; backLabel?: string }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', marginBottom: 14,
      borderRadius: 10, border: '1px dashed #c9d8e6', background: '#f7fafd', fontSize: 12.5, color: '#334155'
    }}>
      <Lightbulb style={{ width: 16, height: 16, color: '#b45309', flexShrink: 0 }} />
      <span style={{ flex: '1 1 260px' }}>
        <strong>Datos sugeridos:</strong> {motivo} Revisa o cambia el monto y pulsa <strong>Guardar</strong>. Todavía no se registró nada.
      </span>
      {onBack && (
        <button type="button" className="ui-btn" style={{ height: 30 }} onClick={onBack}>
          <ArrowLeft /> {backLabel}
        </button>
      )}
    </div>
  )
}
