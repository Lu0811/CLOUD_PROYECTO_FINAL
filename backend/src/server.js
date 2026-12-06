import { getConfig } from './config/env.js'

let config
try {
  config = getConfig()
} catch (error) {
  console.error(`[Arranque cancelado] ${error.message}`)
  process.exit(1)
}

const { createApp } = await import('./app.js')
const { testConnection } = await import('./config/db.js')

let fogRouter = null
if (process.env.FOG_INGESTION_ENABLED === 'true' || process.env.FOG_MONITORING_ENABLED === 'true') {
  const { createFogRuntime } = await import('./fog/runtime.js')
  const { default: pool } = await import('./config/db.js')
  try { fogRouter = createFogRuntime({ pool, ingestionEnabled: process.env.FOG_INGESTION_ENABLED === 'true', nodeAuthJson: process.env.FOG_INGESTION_NODE_AUTH_JSON }) }
  catch { console.error('Invalid Fog ingestion configuration'); process.exit(1) }
}
const app = createApp({ fogRouter })

// Sin HOST escucha en todas las interfaces. Con HOST=127.0.0.1 el backend solo es
// accesible desde esta PC y la red entra por Next.js (puerto 3000).
const onListening = async () => {
  console.log(`Servidor Backend RRHH escuchando en ${config.host || 'todas las interfaces'}:${config.port} (${config.nodeEnv})`)
  console.log(`Orígenes permitidos (CORS): ${config.corsOrigins.join(', ')}`)
  await testConnection()
}

if (config.host) app.listen(config.port, config.host, onListening)
else app.listen(config.port, onListening)

// Sincronización automática con el reloj biométrico ZKTeco.
// Solo se activa en modo local/fog (DEPLOY_MODE !== 'cloud'). En la nube, el agente
// fog corre aparte en la PC de la empresa (ver fog/biometric-agent.js).
if (process.env.DEPLOY_MODE !== 'cloud') {
  const { getBiometricConfig, loadLinkedDevice, syncBiometric } = await import('./services/biometricService.js')
  await loadLinkedDevice()
  const zk = getBiometricConfig()
  const runSync = () => {
    if (!getBiometricConfig().ip) return
    syncBiometric('Automática')
      .then(r => { if (r.nuevas || r.asistencias) console.log(`[Reloj] ${r.nuevas} marcaciones nuevas, ${r.asistencias} asistencias actualizadas`) })
      .catch(err => console.warn(`[Reloj] ${err.message}`))
  }
  setTimeout(runSync, 20_000)
  setInterval(runSync, zk.syncMinutes * 60_000)
  console.log(zk.ip ? `[Reloj] Sincronización con ${zk.ip}:${zk.port} cada ${zk.syncMinutes} min` : '[Reloj] Sin reloj vinculado todavía (se vincula desde Relojes de asistencia)')
}
