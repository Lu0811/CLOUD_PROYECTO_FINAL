import { query } from '../config/db.js'
import { processPendingPunches, getBiometricConfig } from './biometricService.js'

// Protocolo ADMS / iClock push: el reloj ZKTeco envía marcaciones por HTTP.
//
// Flujo:
//  1. GET  /iclock/cdata?SN=xxx  → handshake: el reloj se presenta con su SN.
//  2. POST /iclock/cdata?SN=xxx  → el reloj envía marcaciones en texto plano.
//  3. GET  /iclock/getrequest?SN=xxx → el reloj pregunta si hay comandos pendientes.
//  4. POST /iclock/devicecmd?SN=xxx → el reloj responde a un comando.
//
// El body de las marcaciones viene como text/plain, una línea por marcación:
//   código\tfechaHora\ttipoVerificacion\testadoReloj\tworkCode
// Ejemplo: 12345678\t2024-06-15 08:02:33\t1\t0\t0

const nowLocal = () => {
  const d = new Date()
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

async function findOrCreateDevice(sn, { ip, info = {} } = {}) {
  const [existing] = await query('SELECT id, activo FROM biometrico_dispositivo_adms WHERE serie = ?', [sn])
  if (existing) {
    await query(
      'UPDATE biometrico_dispositivo_adms SET ip_origen = ?, ultimo_contacto = ?, modelo = COALESCE(?, modelo), firmware = COALESCE(?, firmware) WHERE id = ?',
      [ip || null, nowLocal(), info.modelo || null, info.firmware || null, existing.id]
    )
    return { id: existing.id, activo: Boolean(existing.activo) }
  }
  const res = await query(
    `INSERT INTO biometrico_dispositivo_adms (serie, ip_origen, modelo, firmware, push_version, ultimo_contacto)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [sn, ip || null, info.modelo || null, info.firmware || null, info.pushVersion || null, nowLocal()]
  )
  return { id: res.insertId, activo: true }
}

function parseHandshakeParams(qs) {
  return {
    sn: qs.SN || qs.sn || '',
    modelo: qs.options || null,
    firmware: qs.FWVersion || null,
    pushVersion: qs.pushver || qs.PushVersion || null
  }
}

export async function handleHandshake(qs, ip) {
  const params = parseHandshakeParams(qs)
  if (!params.sn) return { status: 400, body: 'ERR: missing SN' }

  const device = await findOrCreateDevice(params.sn, {
    ip,
    info: { modelo: params.modelo, firmware: params.firmware, pushVersion: params.pushVersion }
  })

  if (!device.activo) return { status: 200, body: 'OK' }

  // El reloj espera una respuesta con sus parámetros de operación.
  // GET OK indica al reloj que continúe enviando datos. Los parámetros que siguen
  // le indican cada cuántos segundos hacer push (TransInterval), entre otros.
  const response = [
    'GET OPTION FROM: ' + params.sn,
    'Stamp=9999',
    'OpStamp=9999',
    'ErrorDelay=30',
    'Delay=10',
    'TransTimes=00:00;14:05',
    'TransInterval=60',
    'TransFlag=TransData AttLog\tOpLog\tAttPhoto\tEnrollUser\tEnrollFP\tFaceEnroll',
    'TimeZone=America/Lima',
    'Realtime=1',
    'Encrypt=0'
  ].join('\r\n')

  return { status: 200, body: response }
}

export async function handleAttendanceData(qs, body, ip) {
  const sn = qs.SN || qs.sn || ''
  if (!sn) return { status: 400, body: 'ERR: missing SN' }

  const device = await findOrCreateDevice(sn, { ip })
  if (!device.activo) return { status: 200, body: 'OK: 0' }

  const lines = String(body || '').split('\n').map(l => l.trim()).filter(Boolean)

  let inserted = 0
  const dispositivo = `ADMS:${sn}`

  for (const line of lines) {
    const parts = line.split('\t')
    if (parts.length < 2) continue

    const codigo = (parts[0] || '').trim()
    const fechaHora = (parts[1] || '').trim()
    if (!codigo || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(fechaHora)) continue

    const tipoVerificacion = parts[2] != null ? Number(parts[2]) : null
    const estadoReloj = parts[3] != null ? Number(parts[3]) : null

    const cfg = getBiometricConfig()
    const beforeStart = cfg.fechaInicio && fechaHora.slice(0, 10) < cfg.fechaInicio

    try {
      const res = await query(
        `INSERT IGNORE INTO marcaciones_biometrico
          (codigo_usuario, fecha_hora, tipo_verificacion, estado_reloj, dispositivo, procesada, observacion)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [codigo.slice(0, 20), fechaHora, tipoVerificacion, estadoReloj, dispositivo, beforeStart ? 1 : 0, beforeStart ? 'Anterior a la fecha de inicio del reloj (ZK_FECHA_INICIO)' : null]
      )
      inserted += res.affectedRows || 0
    } catch {
      // duplicate or other constraint: skip
    }
  }

  if (inserted > 0) {
    await query(
      'UPDATE biometrico_dispositivo_adms SET marcaciones_recibidas = marcaciones_recibidas + ? WHERE id = ?',
      [inserted, device.id]
    )
    // Process punches into attendance records in background
    processPendingPunches().catch(err => console.warn(`[ADMS] Error procesando marcaciones: ${err.message}`))
  }

  return { status: 200, body: `OK: ${inserted}` }
}

export async function handleGetRequest(qs, ip) {
  const sn = qs.SN || qs.sn || ''
  if (!sn) return { status: 200, body: 'OK' }

  const [device] = await query('SELECT id FROM biometrico_dispositivo_adms WHERE serie = ?', [sn])
  if (!device) return { status: 200, body: 'OK' }

  await query(
    'UPDATE biometrico_dispositivo_adms SET ultimo_contacto = ?, ip_origen = ? WHERE id = ?',
    [nowLocal(), ip || null, device.id]
  )

  const [cmd] = await query(
    "SELECT id, comando FROM biometrico_adms_comandos WHERE dispositivo_id = ? AND estado = 'PENDIENTE' ORDER BY id LIMIT 1",
    [device.id]
  )
  if (!cmd) return { status: 200, body: 'OK' }

  await query(
    "UPDATE biometrico_adms_comandos SET estado = 'ENVIADO', enviado_at = ? WHERE id = ?",
    [nowLocal(), cmd.id]
  )

  return { status: 200, body: `C:${cmd.id}:${cmd.comando}` }
}

export async function handleDeviceCmd(qs, body) {
  const sn = qs.SN || qs.sn || ''
  if (!sn) return { status: 200, body: 'OK' }

  // Body format: "ID=<cmd_id>&Return=<result>&CMD=<command>"
  const params = {}
  for (const part of String(body || '').split('&')) {
    const [k, ...v] = part.split('=')
    if (k) params[k.trim()] = v.join('=').trim()
  }

  const cmdId = Number(params.ID)
  if (cmdId) {
    await query(
      "UPDATE biometrico_adms_comandos SET estado = 'RESPONDIDO', respuesta = ?, respondido_at = ? WHERE id = ?",
      [String(body || '').slice(0, 2000), nowLocal(), cmdId]
    ).catch(() => {})
  }

  return { status: 200, body: 'OK' }
}

export async function listAdmsDevices() {
  return await query(
    `SELECT id, serie, modelo, firmware, ip_origen AS ip, push_version AS pushVersion,
            DATE_FORMAT(ultimo_contacto, '%Y-%m-%d %H:%i:%s') AS ultimoContacto,
            marcaciones_recibidas AS marcacionesRecibidas, activo,
            DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS registradoAt
     FROM biometrico_dispositivo_adms
     ORDER BY ultimo_contacto DESC`
  )
}

export async function toggleAdmsDevice(id, activo) {
  await query('UPDATE biometrico_dispositivo_adms SET activo = ? WHERE id = ?', [activo ? 1 : 0, id])
}

export async function deleteAdmsDevice(id) {
  await query('DELETE FROM biometrico_dispositivo_adms WHERE id = ?', [id])
}
