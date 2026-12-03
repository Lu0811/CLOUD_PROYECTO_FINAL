'use client'

import { useState } from 'react'
import { Fingerprint, Loader2 } from 'lucide-react'
import { biometricService } from '@/services/biometricService'
import { useToast } from '@/hooks/useToast'

/** Trae ahora mismo las marcaciones del reloj biométrico (sin esperar la sincronización automática). */
export function SyncClockButton({ onSynced }: { onSynced?: () => void }) {
  const toast = useToast()
  const [syncing, setSyncing] = useState(false)

  const handleSync = async () => {
    setSyncing(true)
    try {
      const r = await biometricService.sync()
      toast.success(
        r.nuevas || r.asistencias
          ? `Reloj sincronizado: ${r.nuevas} ${r.nuevas === 1 ? 'marcación nueva' : 'marcaciones nuevas'}, ${r.asistencias} ${r.asistencias === 1 ? 'asistencia actualizada' : 'asistencias actualizadas'}.`
          : 'Reloj sincronizado: no hay marcaciones nuevas.'
      )
      onSynced?.()
    } catch (err: any) {
      toast.error(err.message || 'No se pudo sincronizar con el reloj.')
    } finally {
      setSyncing(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleSync}
      disabled={syncing}
      className="outline-btn btn-sm"
      title="Traer ahora las marcaciones del reloj biométrico"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, fontWeight: 700, whiteSpace: 'nowrap' }}
    >
      {syncing ? <Loader2 className="spinner-icon" style={{ width: 14, height: 14 }} /> : <Fingerprint style={{ width: 14, height: 14 }} />}
      {syncing ? 'Sincronizando...' : 'Sincronizar reloj'}
    </button>
  )
}
