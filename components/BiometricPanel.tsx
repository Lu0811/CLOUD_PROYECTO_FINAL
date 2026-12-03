'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Fingerprint, RefreshCw, Clock3, AlertTriangle, CheckCircle2, XCircle, Loader2, UserX, Info } from 'lucide-react'
import { biometricService, type BiometricStatus, type UnknownBiometricCode, type ObservedPunch } from '@/services/biometricService'
import { useToast } from '@/hooks/useToast'
import { useConfirm } from './ConfirmDialog'

// Desfase a partir del cual se avisa que la hora del reloj está mal (las horas trabajadas saldrían mal).
const CLOCK_WARNING_SECONDS = 120

function formatOffset(seconds: number) {
  const abs = Math.abs(seconds)
  const h = Math.floor(abs / 3600)
  const m = Math.round((abs % 3600) / 60)
  const text = h > 0 ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`
  return `${text} ${seconds > 0 ? 'adelantado' : 'atrasado'}`
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—'
  const [d, t = ''] = String(value).replace('T', ' ').split(' ')
  const [y, mo, day] = d.split('-')
  return `${day}/${mo}/${y} ${t.slice(0, 5)}`
}

const card: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: 14,
  boxShadow: '0 4px 18px rgba(16,47,80,0.05)',
  padding: '22px 24px',
  marginTop: 24
}

const stat: React.CSSProperties = {
  background: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: 10,
  padding: '12px 14px',
  minWidth: 0
}

export function BiometricPanel({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  // El objeto de avisos cambia con cada aviso: se usa por referencia para que
  // un error al cargar no vuelva a disparar la carga en bucle.
  const toastRef = useRef(toast)
  toastRef.current = toast
  const [status, setStatus] = useState<BiometricStatus | null>(null)
  const [unknown, setUnknown] = useState<UnknownBiometricCode[]>([])
  const [observed, setObserved] = useState<ObservedPunch[]>([])
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [adjusting, setAdjusting] = useState(false)

  const load = useCallback(async () => {
    try {
      const [s, u, o] = await Promise.all([
        biometricService.getStatus(),
        biometricService.getUnknownCodes(),
        biometricService.getObserved()
      ])
      setStatus(s)
      setUnknown(u)
      setObserved(o)
    } catch (err: any) {
      toastRef.current.error(err.message || 'No se pudo cargar el estado del reloj.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleSync = async () => {
    setSyncing(true)
    try {
      const r = await biometricService.sync()
      toast.success(
        r.nuevas || r.asistencias
          ? `Sincronizado: ${r.nuevas} marcaciones nuevas, ${r.asistencias} asistencias actualizadas.`
          : 'Sincronizado: no hay marcaciones nuevas.'
      )
    } catch (err: any) {
      toast.error(err.message || 'No se pudo sincronizar con el reloj.')
    } finally {
      setSyncing(false)
      load()
    }
  }

  const handleAdjustTime = async () => {
    const ok = await confirm({
      title: 'Ajustar hora del reloj',
      message: 'El reloj biométrico tomará la hora de este servidor.',
      warning: 'Solo cambia la hora del reloj: no borra marcaciones, usuarios ni huellas.',
      confirmText: 'Ajustar hora'
    })
    if (!ok) return
    setAdjusting(true)
    try {
      const r = await biometricService.adjustTime()
      toast.success(`Hora del reloj ajustada a ${formatDateTime(r.horaAjustada)}.`)
      await biometricService.sync().catch(() => {})
    } catch (err: any) {
      toast.error(err.message || 'No se pudo ajustar la hora del reloj.')
    } finally {
      setAdjusting(false)
      load()
    }
  }

  const last = status?.ultima
  const offset = status?.ultimaExitosa?.desfaseSegundos ?? null
  const clockWrong = offset != null && Math.abs(offset) > CLOCK_WARNING_SECONDS

  return (
    <section style={card} aria-labelledby="biometric-title">
      {confirmDialog}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flex: '1 1 300px' }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: '#eaf0f7', color: 'var(--navy)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <Fingerprint style={{ width: 22, height: 22 }} />
          </div>
          <div>
            <h2 id="biometric-title" style={{ margin: 0, fontSize: 18, color: 'var(--navy)' }}>Reloj biométrico</h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
              Las marcaciones del ZKTeco se convierten en asistencias automáticamente
              {status?.configurado ? ` cada ${status.sincronizacionMinutos} min` : ''}. El ID de usuario en el reloj debe ser el DNI.
            </p>
          </div>
        </div>
        {status?.configurado && (
          <button type="button" className="primary-btn" onClick={handleSync} disabled={syncing} style={{ whiteSpace: 'nowrap' }}>
            {syncing ? <Loader2 className="spinner-icon" style={{ width: 15, height: 15 }} /> : <RefreshCw style={{ width: 15, height: 15 }} />}
            {syncing ? 'Sincronizando...' : 'Sincronizar ahora'}
          </button>
        )}
      </div>

      {loading ? (
        <div style={{ padding: '20px 0', color: '#64748b', fontSize: 13, display: 'flex', gap: 8, alignItems: 'center' }}>
          <Loader2 className="spinner-icon" style={{ width: 16, height: 16 }} /> Cargando estado del reloj...
        </div>
      ) : !status?.configurado ? (
        <div style={{ marginTop: 16, padding: '12px 16px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 13, color: '#475569', display: 'flex', gap: 8 }}>
          <Info style={{ width: 16, height: 16, flexShrink: 0, marginTop: 1, color: '#0284c7' }} />
          <span>Todavía no hay un reloj vinculado. Búscalo arriba en <strong>Relojes disponibles en la red</strong> y pulsa "Vincular".</span>
        </div>
      ) : (
        <>
          {/* Estado de la conexión */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginTop: 18 }}>
            <div style={stat}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Conexión</div>
              <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 14, color: last?.estado === 'ERROR' ? '#b91c1c' : last ? '#15803d' : '#64748b' }}>
                {last?.estado === 'ERROR' ? <XCircle style={{ width: 16, height: 16 }} /> : last ? <CheckCircle2 style={{ width: 16, height: 16 }} /> : null}
                {last?.estado === 'ERROR' ? 'Sin conexión' : last ? 'Conectado' : 'Sin sincronizar'}
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>{status.direccion}</div>
            </div>
            <div style={stat}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Última sincronización</div>
              <div style={{ marginTop: 6, fontWeight: 800, fontSize: 14, color: 'var(--navy)' }}>{formatDateTime(status.ultimaExitosa?.finalizada)}</div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                {status.ultimaExitosa ? `${status.ultimaExitosa.nuevas} nuevas · ${status.ultimaExitosa.asistencias} asistencias` : 'Aún no se sincronizó'}
              </div>
            </div>
            <div style={stat}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Hora del reloj</div>
              <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 14, color: clockWrong ? '#b45309' : '#15803d' }}>
                <Clock3 style={{ width: 16, height: 16 }} />
                {offset == null ? '—' : clockWrong ? formatOffset(offset) : 'Correcta'}
              </div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>Comparada con este servidor</div>
            </div>
            <div style={stat}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Marcaciones guardadas</div>
              <div style={{ marginTop: 6, fontWeight: 800, fontSize: 14, color: 'var(--navy)' }}>{status.marcacionesTotales.toLocaleString('es-PE')}</div>
              <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>
                {status.fechaInicio ? `Cuentan desde el ${formatDateTime(status.fechaInicio).slice(0, 10)}` : 'Se procesan todas'}
              </div>
            </div>
          </div>

          {last?.estado === 'ERROR' && (
            <div role="alert" style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: 13, display: 'flex', gap: 8 }}>
              <XCircle style={{ width: 16, height: 16, flexShrink: 0, marginTop: 1 }} />
              <span><strong>Último intento ({formatDateTime(last.finalizada)}):</strong> {last.mensaje}</span>
            </div>
          )}

          {clockWrong && (
            <div role="alert" style={{ marginTop: 12, padding: '12px 14px', borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: 13, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <AlertTriangle style={{ width: 18, height: 18, flexShrink: 0 }} />
              <span style={{ flex: '1 1 300px' }}>
                La hora del reloj está <strong>{formatOffset(offset!)}</strong>. Las marcaciones nuevas se guardarían con la hora equivocada
                y las horas trabajadas saldrían mal.
              </span>
              {isAdmin ? (
                <button type="button" className="outline-btn" onClick={handleAdjustTime} disabled={adjusting} style={{ whiteSpace: 'nowrap' }}>
                  {adjusting ? <Loader2 className="spinner-icon" style={{ width: 15, height: 15 }} /> : <Clock3 style={{ width: 15, height: 15 }} />}
                  Ajustar hora del reloj
                </button>
              ) : (
                <span style={{ fontSize: 12 }}>Pide a un administrador que ajuste la hora.</span>
              )}
            </div>
          )}

          {/* Códigos que no son trabajadores */}
          {unknown.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h3 style={{ margin: '0 0 4px', fontSize: 14, color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <UserX style={{ width: 16, height: 16, color: '#b45309' }} /> Marcan en el reloj pero no están registrados ({unknown.length})
              </h3>
              <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#64748b' }}>
                Registra al trabajador con ese DNI en Trabajadores: sus marcaciones se convertirán en asistencias en la siguiente sincronización.
              </p>
              <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 10 }}>
                <table style={{ width: '100%', minWidth: 520 }}>
                  <thead>
                    <tr><th>ID en el reloj</th><th>Nombre en el reloj</th><th>Marcaciones</th><th>Última</th><th>Nota</th></tr>
                  </thead>
                  <tbody>
                    {unknown.map(u => (
                      <tr key={u.codigo}>
                        <td style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 700 }}>{u.codigo}</td>
                        <td>{u.nombreEnReloj || '—'}</td>
                        <td>{u.marcaciones}</td>
                        <td>{formatDateTime(u.ultima)}</td>
                        <td style={{ color: u.pareceDni ? '#475569' : '#b45309' }}>
                          {u.pareceDni ? 'Registrar con este DNI' : 'El ID no es un DNI: cámbialo en el reloj'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Marcaciones que no generaron asistencia */}
          {observed.length > 0 && (
            <div style={{ marginTop: 20 }}>
              <h3 style={{ margin: '0 0 4px', fontSize: 14, color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle style={{ width: 16, height: 16, color: '#b45309' }} /> Marcaciones para revisar ({observed.length})
              </h3>
              <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#64748b' }}>
                No se convirtieron en asistencia para no cambiar datos pagados o corregidos a mano. Revísalas y corrige la asistencia si hace falta.
              </p>
              <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 10, maxHeight: 280, overflowY: 'auto' }}>
                <table style={{ width: '100%', minWidth: 520 }}>
                  <thead>
                    <tr><th>Fecha y hora</th><th>Trabajador</th><th>Motivo</th></tr>
                  </thead>
                  <tbody>
                    {observed.map(o => (
                      <tr key={o.id}>
                        <td>{formatDateTime(o.fechaHora)}</td>
                        <td>{o.trabajador || o.codigo}</td>
                        <td style={{ whiteSpace: 'normal' }}>{o.observacion}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
