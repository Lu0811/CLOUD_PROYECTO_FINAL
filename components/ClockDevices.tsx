'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Cloud, Cpu, Link2, Loader2, Lock, Power, PowerOff, Radar, RefreshCw, Trash2, Unlink, Wifi, WifiOff, X } from 'lucide-react'
import { ApiError } from '@/services/api'
import { biometricService, type AdmsDevice, type BiometricDevice, type BiometricStatus, type FoundDevice } from '@/services/biometricService'
import { useToast } from './Toast'
import { useConfirm } from './ConfirmDialog'
import { ClockHelp } from './ClockHelp'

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

function timeAgo(isoStr: string | null): string {
  if (!isoStr) return 'Nunca'
  const diff = Date.now() - new Date(isoStr.replace(' ', 'T')).getTime()
  if (diff < 0) return 'Justo ahora'
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'Hace un momento'
  if (mins < 60) return `Hace ${mins} min`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `Hace ${hours} h`
  const days = Math.floor(hours / 24)
  return `Hace ${days} día${days > 1 ? 's' : ''}`
}

// ─── Sección ADMS: dispositivos que se conectan solos por HTTP (modo nube) ───

function AdmsSection({ devices, onRefresh }: { devices: AdmsDevice[]; onRefresh: () => void }) {
  const toast = useToast()
  const [confirm, confirmDialog] = useConfirm()
  const [busy, setBusy] = useState<number | null>(null)

  const toggle = async (d: AdmsDevice) => {
    setBusy(d.id)
    try {
      await biometricService.toggleAdmsDevice(d.id, !d.activo)
      toast.success(d.activo ? 'Dispositivo desactivado' : 'Dispositivo activado')
      onRefresh()
    } catch (err: any) {
      toast.error(err.message || 'Error al cambiar estado')
    } finally {
      setBusy(null)
    }
  }

  const remove = async (d: AdmsDevice) => {
    const ok = await confirm({
      title: 'Eliminar dispositivo',
      message: <>Se eliminará el registro del reloj <strong>{d.serie}</strong>. Si el reloj sigue configurado con este servidor, volverá a aparecer en su próxima conexión.</>,
      warning: 'Las marcaciones ya guardadas se conservan.',
      confirmText: 'Eliminar',
      tone: 'danger'
    })
    if (!ok) return
    try {
      await biometricService.deleteAdmsDevice(d.id)
      toast.success('Dispositivo eliminado')
      onRefresh()
    } catch (err: any) {
      toast.error(err.message || 'Error al eliminar')
    }
  }

  return (
    <>
      {confirmDialog}
      <section style={card} aria-labelledby="adms-title">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 id="adms-title" style={{ margin: 0, fontSize: 16, color: 'var(--navy)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Cloud style={{ width: 18, height: 18 }} /> Relojes conectados
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
              Los relojes configurados con este servidor aparecen automáticamente cuando envían datos. No hace falta buscarlos.
            </p>
          </div>
          <button type="button" className="ui-btn" onClick={onRefresh}>
            <RefreshCw /> Actualizar
          </button>
        </div>

        {devices.length === 0 ? (
          <div className="ui-alert" style={{ marginTop: 14 }}>
            <Cloud />
            <span>
              Ningún reloj se ha conectado todavía. Configura el reloj en <strong>Menú → Comunicación →
              Conf. Srvr. de Nube (ADMS)</strong> con la dirección de este servidor y espera unos segundos.
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
            {devices.map(d => {
              const online = d.ultimoContacto && (Date.now() - new Date(d.ultimoContacto.replace(' ', 'T')).getTime()) < 5 * 60_000
              return (
                <div key={d.id} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '12px 14px', borderRadius: 10, flexWrap: 'wrap',
                  border: `1px solid ${online ? '#bbf7d0' : d.activo ? '#e2e8f0' : '#fecaca'}`,
                  background: online ? '#f0fdf4' : d.activo ? '#fff' : '#fef2f2',
                  opacity: d.activo ? 1 : 0.7
                }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span style={{
                      width: 36, height: 36, borderRadius: 9, display: 'grid', placeItems: 'center',
                      background: online ? '#dcfce7' : '#eaf2f8', color: online ? '#15803d' : 'var(--navy)'
                    }}>
                      {online ? <Wifi style={{ width: 18, height: 18 }} /> : <Cpu style={{ width: 18, height: 18 }} />}
                    </span>
                    <span>
                      <strong style={{ fontSize: 14, color: 'var(--navy)' }}>{d.modelo || 'Reloj ZKTeco'}</strong>
                      <span style={{ display: 'block', fontSize: 12, color: '#64748b' }}>
                        Serie {d.serie}
                        {d.firmware ? ` · FW ${d.firmware}` : ''}
                        {d.ip ? ` · ${d.ip}` : ''}
                      </span>
                      <span style={{ display: 'block', fontSize: 11.5, color: online ? '#15803d' : '#94a3b8', fontWeight: 600, marginTop: 1 }}>
                        {online ? 'En línea' : timeAgo(d.ultimoContacto)}
                        {d.marcacionesRecibidas > 0 ? ` · ${d.marcacionesRecibidas.toLocaleString('es-PE')} marcaciones recibidas` : ''}
                      </span>
                    </span>
                  </span>
                  <span style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="ui-btn ghost" title={d.activo ? 'Desactivar' : 'Activar'} onClick={() => toggle(d)} disabled={busy != null}>
                      {busy === d.id ? <Loader2 className="spinner-icon" /> : d.activo ? <PowerOff style={{ width: 15, height: 15 }} /> : <Power style={{ width: 15, height: 15 }} />}
                    </button>
                    <button type="button" className="ui-btn ghost" style={{ color: 'var(--bad)' }} title="Eliminar" onClick={() => remove(d)} disabled={busy != null}>
                      <Trash2 style={{ width: 15, height: 15 }} />
                    </button>
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <AdmsHelp noDevices={devices.length === 0} hasOffline={devices.some(d => d.ultimoContacto && (Date.now() - new Date(d.ultimoContacto.replace(' ', 'T')).getTime()) >= 5 * 60_000)} />
    </>
  )
}

function AdmsHelp({ noDevices, hasOffline }: { noDevices: boolean; hasOffline: boolean }) {
  const SETUP_STEPS = [
    { title: 'Entra al menú del reloj', body: <>En el reloj ZKTeco, ve a <strong>Menú → Comunicación → Conf. Srvr. de Nube</strong> (o <strong>ADMS</strong> según el modelo).</> },
    { title: 'Activa el modo ADMS', body: <>Pon <strong>Modo de servidor de nube: Habilitar</strong> (o ADMS: Sí).</> },
    { title: 'Configura la dirección del servidor', body: <>En <strong>Dirección del servidor</strong> escribe la IP pública o dominio de este sistema. En <strong>Puerto</strong> pon el puerto del servidor (normalmente <strong>80</strong>). HTTPS apagado.</> },
    { title: 'Revisa la red del reloj', body: <>En <strong>Menú → Comunicación → Ethernet</strong>, asegúrate de que el reloj tiene IP, máscara y puerta de enlace para salir a Internet. Si el reloj está conectado al hotspot de un celular, la puerta de enlace suele ser <strong>192.168.43.1</strong>.</> },
    { title: 'Espera la conexión', body: <>El reloj se conectará automáticamente en unos segundos y aparecerá arriba. Las marcaciones se envían en tiempo real.</> }
  ]

  const TROUBLESHOOT_STEPS = [
    { title: 'El reloj no tiene Internet', body: <>El reloj necesita salir a Internet para llegar al servidor. Revisa que tenga <strong>IP, máscara y puerta de enlace</strong> correctos en <strong>Menú → Comunicación → Ethernet</strong>. Prueba que el cable esté conectado al router (lucecita encendida en el puerto).</> },
    { title: 'La dirección del servidor está mal', body: <>En el reloj, en <strong>Conf. Srvr. de Nube</strong>, revisa que la <strong>dirección</strong> sea exactamente la IP pública (o dominio) de este sistema, y el <strong>puerto</strong> sea el correcto (normalmente <strong>80</strong>). Si cambió la IP del servidor, hay que actualizarla en el reloj.</> },
    { title: 'El puerto no está abierto en el servidor', body: <>En AWS, el <strong>Security Group</strong> de la instancia EC2 debe permitir entrada TCP en el puerto configurado (80) desde cualquier IP (<strong>0.0.0.0/0</strong>). Si hay un firewall o Nginx delante, también debe dejar pasar las rutas <strong>/iclock/*</strong>.</> },
    { title: 'El modo ADMS no está activado', body: <>En el reloj, <strong>Modo de servidor de nube</strong> debe estar en <strong>Habilitar</strong>. Si solo dice &quot;Ethernet&quot; sin opción de nube, el firmware del reloj puede no soportar ADMS: consulta con el proveedor.</> },
    { title: 'La puerta de enlace del reloj es incorrecta', body: <>La <strong>puerta de enlace</strong> debe ser la IP del router al que está conectado el reloj. Ejemplo: si el reloj tiene IP <strong>192.168.1.201</strong>, la puerta de enlace suele ser <strong>192.168.1.1</strong>. Si está en el hotspot de un celular: <strong>192.168.43.1</strong>. Sin puerta de enlace correcta, el reloj no puede salir de su red local.</> },
    { title: 'Sigue sin conectarse', body: <>Reinicia el reloj (apágalo 30 segundos). Si sigue sin aparecer, prueba hacer ping desde otra PC en la misma red del reloj hacia la IP pública del servidor para confirmar que hay conectividad. Mientras tanto, la asistencia se puede cargar con la <strong>Plantilla de Excel</strong> en Asistencia.</> }
  ]

  return (
    <details open={noDevices || hasOffline} style={{ border: '1px solid #e2e8f0', borderRadius: 12, background: '#fff' }}>
      <summary style={{ listStyle: 'none', cursor: 'pointer', padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <Cloud style={{ width: 18, height: 18, color: '#2f6690' }} />
        <strong style={{ fontSize: 14, color: 'var(--navy)', flex: 1 }}>
          {noDevices ? 'Cómo configurar el reloj para conectarse a este servidor' : '¿El reloj no se conecta? Revisa estas causas'}
        </strong>
      </summary>

      {noDevices && (
        <>
          <div style={{ padding: '0 18px 8px', fontSize: 12.5, color: '#475569', fontWeight: 600 }}>Configuración inicial</div>
          <ol style={{ margin: 0, padding: '0 18px 12px 18px', listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {SETUP_STEPS.map((s, i) => (
              <li key={s.title} style={{ display: 'flex', gap: 10, padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #eef2f6' }}>
                <span style={{ width: 22, height: 22, borderRadius: '50%', background: '#eaf2f8', color: 'var(--navy)', display: 'grid', placeItems: 'center', fontSize: 11.5, fontWeight: 800, flexShrink: 0 }}>{i + 1}</span>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--navy)' }}>{s.title}</div>
                  <div style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.55, marginTop: 2 }}>{s.body}</div>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}

      <div style={{ padding: '0 18px 8px', fontSize: 12.5, color: '#475569', fontWeight: 600 }}>
        {noDevices ? '¿Ya lo configuraste y no aparece?' : 'Causas frecuentes'}
      </div>
      <ol style={{ margin: 0, padding: '0 18px 16px 18px', listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {TROUBLESHOOT_STEPS.map((s, i) => (
          <li key={s.title} style={{ display: 'flex', gap: 10, padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #eef2f6' }}>
            <span style={{ width: 22, height: 22, borderRadius: '50%', background: '#fef3c7', color: '#92400e', display: 'grid', placeItems: 'center', fontSize: 11.5, fontWeight: 800, flexShrink: 0 }}>{i + 1}</span>
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--navy)' }}>{s.title}</div>
              <div style={{ fontSize: 12.5, color: '#475569', lineHeight: 1.55, marginTop: 2 }}>{s.body}</div>
            </div>
          </li>
        ))}
      </ol>
    </details>
  )
}

// ─── Sección LAN: búsqueda de relojes en la red local ───

function LanSection({ onChanged }: { onChanged?: () => void }) {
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
    <>
      {confirmDialog}

      <section style={card} aria-labelledby="scan-title">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h2 id="scan-title" style={{ margin: 0, fontSize: 16, color: 'var(--navy)' }}>Relojes disponibles en la red</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
              Conecta el reloj al router con su cable, enciéndelo y pulsa Buscar. Luego elige &quot;Vincular&quot;: no hace falta saber su IP.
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

      <ClockHelp
        redes={scan?.redes || []}
        open={(scan != null && !scanning && scan.relojes.length === 0) || deviceState === 'offline'}
      />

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
                <Field label="Numero de serie" value={device.serie} />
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
    </>
  )
}

// ─── Componente principal: elige modo según lo que reporte el backend ───

export function ClockDevices({ onChanged }: { onChanged?: () => void }) {
  const [status, setStatus] = useState<BiometricStatus | null>(null)
  const [loading, setLoading] = useState(true)

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await biometricService.getStatus())
    } catch { /* ignore */ }
    setLoading(false)
  }, [])
  useEffect(() => { loadStatus() }, [loadStatus])

  if (loading) return <div style={{ padding: 20, textAlign: 'center', color: '#64748b' }}>Cargando...</div>

  const isCloud = status?.modoCloud

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {isCloud ? (
        <AdmsSection devices={status?.admsDevices || []} onRefresh={loadStatus} />
      ) : (
        <LanSection onChanged={onChanged} />
      )}
    </div>
  )
}
