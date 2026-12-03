'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Cpu, Link2, Loader2, Lock, Radar, RefreshCw, Unlink, Wifi, WifiOff, X } from 'lucide-react'
import { ApiError } from '@/services/api'
import { biometricService, type BiometricDevice, type FoundDevice } from '@/services/biometricService'
import { useToast } from './Toast'
import { useConfirm } from './ConfirmDialog'
import { ClockHelp } from './ClockHelp'

// Relojes de asistencia: se buscan en la red y se vinculan con un botón (sin escribir IP).
// Si el router le cambia la IP al reloj, el sistema lo vuelve a encontrar por su número de serie.

const card: React.CSSProperties = { background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '18px 20px' }

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ padding: '9px 12px', borderRadius: 8, background: '#f8fafc', border: '1px solid #eef2f6' }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.3 }}>{label}</div>
      <div style={{ marginTop: 3, fontSize: 13.5, fontWeight: 700, color: value == null || value === '' ? '#94a3b8' : 'var(--navy)', wordBreak: 'break-word' }}>
        {value == null || value === '' ? 'No informa' : value}
      </div>
    </div>
  )
}

/** Pide la clave de comunicación cuando el reloj la tiene puesta. */
function KeyDialog({ device, onClose, onLinked }: { device: FoundDevice; onClose: () => void; onLinked: () => void }) {
  const toast = useToast()
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      await biometricService.link(device.ip, device.port, key.trim())
      toast.success('Reloj vinculado. Ya empieza a traer las marcaciones.')
      onLinked()
    } catch (err: any) {
      setError(err.message || 'No se pudo vincular el reloj')
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="modal-overlay" style={{ zIndex: 9500 }}>
      <div className="modal-dialog" style={{ maxWidth: 420 }}>
        <div className="modal-header">
          <h3>Clave del reloj</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X /></button>
        </div>
        <form onSubmit={submit}>
          <div className="modal-body">
            <p style={{ margin: 0, fontSize: 13, color: '#475569', lineHeight: 1.5 }}>
              Este reloj está protegido con una <strong>clave de comunicación</strong>. En el reloj se ve en
              <strong> Menú → Comunicación → Clave (Comm Key)</strong>.
            </p>
            <div className="form-group">
              <label>Clave de comunicación</label>
              <input autoFocus inputMode="numeric" value={key} onChange={e => setKey(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="Solo números, ej. 123456" />
            </div>
            {error && <div className="ui-alert bad" role="alert">{error}</div>}
          </div>
          <div className="modal-footer">
            <button type="button" className="outline-btn" onClick={onClose} disabled={saving}>Cancelar</button>
            <button type="submit" className="primary-btn" disabled={saving || !key}>{saving && <Loader2 className="spinner-icon" />} Vincular</button>
          </div>
        </form>
      </div>
    </div>
  )
}

export function ClockDevices({ onChanged }: { onChanged?: () => void }) {
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  const [device, setDevice] = useState<BiometricDevice | null>(null)
  const [deviceState, setDeviceState] = useState<'loading' | 'ok' | 'offline' | 'not-configured'>('loading')
  const [deviceError, setDeviceError] = useState('')
  const [scan, setScan] = useState<{ redes: string[]; relojes: FoundDevice[] } | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState('')
  const [linkingIp, setLinkingIp] = useState<string | null>(null)
  const [askKeyFor, setAskKeyFor] = useState<FoundDevice | null>(null)

  const loadDevice = useCallback(async () => {
    setDeviceState('loading')
    try {
      setDevice(await biometricService.getDevice())
      setDeviceState('ok')
    } catch (err: any) {
      setDevice(null)
      if (err instanceof ApiError && err.code === 'ZK_NOT_CONFIGURED') setDeviceState('not-configured')
      else { setDeviceState('offline'); setDeviceError(err.message || 'El reloj no responde.') }
    }
  }, [])
  useEffect(() => { loadDevice() }, [loadDevice])

  const runScan = useCallback(async () => {
    setScanning(true)
    setScanError('')
    try {
      setScan(await biometricService.findDevices())
    } catch (err: any) {
      setScanError(err.message || 'No se pudo buscar en la red.')
    } finally {
      setScanning(false)
    }
  }, [])

  // Sin reloj vinculado, se busca de una vez: lo normal es que aparezca solo.
  useEffect(() => { if (deviceState === 'not-configured' && !scan && !scanning) runScan() }, [deviceState, scan, scanning, runScan])

  const afterLink = async () => {
    setAskKeyFor(null)
    await loadDevice()
    await runScan()
    onChanged?.()
  }

  const link = async (r: FoundDevice) => {
    if (!r.claveConocida && r.requiereClave) { setAskKeyFor(r); return }
    if (device || deviceState === 'offline') {
      const ok = await confirm({
        title: 'Cambiar de reloj',
        message: <>Se vinculará el reloj de <strong>{r.ip}</strong>{r.modelo ? ` (${r.modelo})` : ''} en lugar del actual.</>,
        warning: 'Las marcaciones y asistencias ya guardadas se conservan.',
        confirmText: 'Vincular este reloj'
      })
      if (!ok) return
    }
    setLinkingIp(r.ip)
    try {
      await biometricService.link(r.ip, r.port)
      toast.success('Reloj vinculado. Ya empieza a traer las marcaciones.')
      await afterLink()
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'ZK_KEY_REQUIRED') setAskKeyFor(r)
      else toast.error(err.message || 'No se pudo vincular el reloj')
    } finally {
      setLinkingIp(null)
    }
  }

  const unlink = async () => {
    const ok = await confirm({
      title: 'Desvincular reloj',
      message: 'El sistema dejará de traer marcaciones de este reloj.',
      warning: 'Las marcaciones y asistencias ya guardadas se conservan. Puedes volver a vincularlo cuando quieras.',
      confirmText: 'Desvincular',
      tone: 'danger'
    })
    if (!ok) return
    try {
      await biometricService.unlink()
      toast.success('Reloj desvinculado')
      await loadDevice()
      onChanged?.()
    } catch (err: any) {
      toast.error(err.message || 'No se pudo desvincular')
    }
  }

  const usage = device?.marcaciones != null && device?.capacidadMarcaciones
    ? Math.round((device.marcaciones / device.capacidadMarcaciones) * 100) : null
  const hasLinked = deviceState === 'ok' || deviceState === 'offline'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {confirmDialog}

      {/* BUSCAR Y VINCULAR */}
      <section style={card} aria-labelledby="scan-title">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 id="scan-title" style={{ margin: 0, fontSize: 16, color: 'var(--navy)' }}>Relojes disponibles en la red</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
              Conecta el reloj al router con su cable, enciéndelo y pulsa Buscar. Luego elige "Vincular": no hace falta saber su IP.
            </p>
          </div>
          <button type="button" className="ui-btn primary" onClick={runScan} disabled={scanning}>
            {scanning ? <Loader2 className="spinner-icon" /> : <Radar />} {scanning ? 'Buscando…' : 'Buscar relojes'}
          </button>
        </div>

        {scanError && <div className="ui-alert bad" style={{ marginTop: 12 }}>{scanError}</div>}
        {scanning && !scan && <div style={{ marginTop: 14, fontSize: 13, color: '#64748b' }}>Buscando relojes en la red… (unos segundos)</div>}

        {scan && (
          <div style={{ marginTop: 14, opacity: scanning ? 0.6 : 1 }}>
            {scan.relojes.length === 0 ? (
              <div className="ui-alert">
                <Radar />
                <span>
                  No se encontró ningún reloj en la red ({scan.redes.join(', ') || 'sin red'}). Revisa que esté encendido,
                  conectado con cable al mismo router que esta PC, y vuelve a buscar.
                </span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {scan.relojes.map(r => (
                  <div key={r.ip} style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 14px', borderRadius: 10, flexWrap: 'wrap',
                    border: `1px solid ${r.configurado ? '#bbf7d0' : '#e2e8f0'}`, background: r.configurado ? '#f0fdf4' : '#fff'
                  }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                      <span style={{ width: 36, height: 36, borderRadius: 9, background: '#eaf2f8', color: 'var(--navy)', display: 'grid', placeItems: 'center' }}>
                        <Cpu style={{ width: 18, height: 18 }} />
                      </span>
                      <span>
                        <strong style={{ fontSize: 14, color: 'var(--navy)' }}>{r.modelo || 'Reloj ZKTeco'}</strong>
                        <span style={{ display: 'block', fontSize: 12, color: '#64748b' }}>
                          {r.serie ? `Serie ${r.serie} · ` : ''}{r.ip}
                          {r.requiereClave && !r.claveConocida && <> · <Lock style={{ width: 11, height: 11, verticalAlign: -1 }} /> pide clave</>}
                        </span>
                      </span>
                    </span>
                    {r.configurado
                      ? <span className="ui-chip ok"><CheckCircle2 /> Vinculado</span>
                      : (
                        <button type="button" className="ui-btn primary" onClick={() => link(r)} disabled={linkingIp != null}>
                          {linkingIp === r.ip ? <Loader2 className="spinner-icon" /> : <Link2 />} Vincular
                        </button>
                      )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* GUÍA: ¿no aparece el reloj? (abierta si la búsqueda no encontró nada o el reloj no responde) */}
      <ClockHelp
        redes={scan?.redes || []}
        open={(scan != null && !scanning && scan.relojes.length === 0) || deviceState === 'offline'}
      />

      {/* RELOJ VINCULADO */}
      {hasLinked && (
        <section style={card} aria-labelledby="device-title">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ width: 38, height: 38, borderRadius: 10, display: 'grid', placeItems: 'center', background: deviceState === 'ok' ? '#edf7f2' : '#fef2f2', color: deviceState === 'ok' ? '#1f7a55' : '#b91c1c' }}>
                {deviceState === 'ok' ? <Wifi style={{ width: 20, height: 20 }} /> : <WifiOff style={{ width: 20, height: 20 }} />}
              </div>
              <div>
                <h2 id="device-title" style={{ margin: 0, fontSize: 16, color: 'var(--navy)' }}>Reloj vinculado</h2>
                <div style={{ fontSize: 12.5, color: deviceState === 'ok' ? '#15803d' : '#b91c1c', marginTop: 2, fontWeight: 600 }}>
                  {deviceState === 'ok' ? `Conectado · ${device?.direccion}` : 'No responde en este momento'}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="ui-btn" onClick={loadDevice}><RefreshCw /> Volver a consultar</button>
              <button type="button" className="ui-btn ghost" style={{ color: 'var(--bad)' }} onClick={unlink}><Unlink /> Desvincular</button>
            </div>
          </div>

          {deviceState === 'ok' && device && (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, marginTop: 14 }}>
                <Field label="Modelo" value={[device.nombre, device.plataforma].filter(Boolean).join(' · ') || null} />
                <Field label="Número de serie" value={device.serie} />
                <Field label="Firmware" value={device.firmware} />
                <Field label="Personas registradas" value={device.usuarios} />
                <Field label="Marcaciones en memoria" value={device.marcaciones == null ? null : `${device.marcaciones.toLocaleString('es-PE')}${usage != null ? ` (${usage} % de su capacidad)` : ''}`} />
                <Field label="Hora del reloj" value={device.hora ? `${device.hora.slice(8, 10)}/${device.hora.slice(5, 7)}/${device.hora.slice(0, 4)} ${device.hora.slice(11, 16)}` : null} />
              </div>
              {usage != null && usage >= 80 && (
                <div className="ui-alert warn" style={{ marginTop: 10 }}>
                  La memoria de marcaciones del reloj está al {usage} %. Cuando se llene, deja de guardar marcaciones nuevas: conviene vaciarla desde
                  el propio reloj (las marcaciones ya están copiadas en el sistema).
                </div>
              )}
            </>
          )}
          {deviceState === 'offline' && (
            <div className="ui-alert" style={{ marginTop: 12 }}>
              <WifiOff />
              <span>
                {deviceError} Si el reloj está apagado o desconectado, al volver lo encuentra solo (aunque el router le dé otra IP).
                Mientras tanto la asistencia se puede cargar con Excel.
              </span>
            </div>
          )}
        </section>
      )}

      {askKeyFor && <KeyDialog device={askKeyFor} onClose={() => setAskKeyFor(null)} onLinked={afterLink} />}
    </div>
  )
}
