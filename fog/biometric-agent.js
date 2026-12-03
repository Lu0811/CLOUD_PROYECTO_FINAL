#!/usr/bin/env node
// ============================================================================
// AGENTE FOG: Sincronización biométrica ZKTeco
// ============================================================================
//
// Este proceso corre en la PC de cada local/tienda (fog/edge) y sincroniza las
// marcaciones del reloj ZKTeco con la base de datos, sea local o cloud (RDS).
//
// Uso:
//   node fog/biometric-agent.js
//
// Se ejecuta en bucle (cada ZK_SYNC_MINUTOS minutos) y es independiente del
// backend web. Pensado para cuando la API corre en la nube (Lambda) pero el
// reloj sigue en la red local de cada tienda.
//
// Configuración: lee el mismo backend/.env (o las variables de entorno del SO).
//   - DATABASE_URL o DB_HOST/DB_USER/DB_PASSWORD/DB_NAME (apuntar a RDS en cloud)
//   - ZK_IP, ZK_PORT, ZK_COMM_KEY, ZK_FECHA_INICIO
//   - FOG_LOCAL_ID: ID del local/tienda en la tabla `locales` (para multi-tienda)
//
// En modo multi-tienda (cloud), cada local tiene su propia PC con este agente.
// FOG_LOCAL_ID identifica de qué local vienen las marcaciones.
//
// ============================================================================

import path from 'path'
import { fileURLToPath } from 'url'
import dotenv from 'dotenv'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '../backend/.env') })

const { getBiometricConfig, loadLinkedDevice, syncBiometric } = await import('../backend/src/services/biometricService.js')
const { testConnection } = await import('../backend/src/config/db.js')

const localId = process.env.FOG_LOCAL_ID ? Number(process.env.FOG_LOCAL_ID) : null
const localLabel = localId ? ` (local #${localId})` : ''

console.log(`[Fog Agent] Agente biométrico iniciando...${localLabel}`)

const dbOk = await testConnection()
if (!dbOk) {
  console.error('[Fog Agent] No se pudo conectar a la base de datos. Verifica DATABASE_URL o DB_HOST/DB_USER/DB_PASSWORD.')
  process.exit(1)
}

await loadLinkedDevice()
const zk = getBiometricConfig()

if (!zk.ip) {
  console.warn('[Fog Agent] No hay reloj vinculado (ZK_IP vacío y sin dispositivo en la BD). Esperando configuración...')
}

const runSync = async () => {
  const config = getBiometricConfig()
  if (!config.ip) return

  try {
    const r = await syncBiometric('Automática (Fog Agent)', { localId })
    if (r.nuevas || r.asistencias) {
      console.log(`[Fog Agent]${localLabel} ${r.nuevas} marcaciones nuevas, ${r.asistencias} asistencias actualizadas`)
    }
  } catch (err) {
    console.warn(`[Fog Agent]${localLabel} Error en sincronización: ${err.message}`)
  }
}

// Primera sincronización a los 10 segundos, luego en bucle.
setTimeout(runSync, 10_000)
setInterval(runSync, zk.syncMinutes * 60_000)

console.log(
  zk.ip
    ? `[Fog Agent]${localLabel} Sincronización con ${zk.ip}:${zk.port} cada ${zk.syncMinutes} min`
    : `[Fog Agent]${localLabel} Sin reloj configurado. Se reintenta cada ciclo.`
)
console.log('[Fog Agent] Presiona Ctrl+C para detener.')
