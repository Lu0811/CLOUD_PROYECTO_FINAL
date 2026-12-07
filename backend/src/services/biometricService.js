import { query } from '../config/db.js'
import { httpError } from '../utils/httpError.js'
import { assertPeriodNotPaid } from '../utils/lockPeriod.js'
import { discoverDevices } from './biometricDiscovery.js'
import { createZkClient, toLocalString, ZkDeviceError } from './zkClient.js'
import { pairPunches, localToMinutes } from './biometricPairing.js'
import { findOverlappingAttendance } from './attendanceOverlap.js'
import { listAdmsDevices } from './admsService.js'

// Sincronización con el reloj biométrico ZKTeco. El ID de usuario del reloj es
// el DNI del trabajador. Ver database/migrations/002_reloj_biometrico.sql.

const DEVICE = '' // un solo reloj; la columna permite varios en el futuro
const MIN_FULL_SHIFT = 420 // misma regla que la asistencia manual: < 7 h = "Revisar"

export const OBS = {
  BEFORE_START: 'Anterior a la fecha de inicio del reloj (ZK_FECHA_INICIO)',
  DUPLICATE: 'Marcación repetida (menos de 3 minutos de la anterior)',
  INACTIVE: 'Trabajador dado de baja',
  PERIOD_PAID: 'Período ya pagado: no se modificó la asistencia',
  OVERLAP: 'Se cruza con otra asistencia ya registrada (a mano o importada)',
  MANUAL_EDITED: 'La asistencia de este turno fue modificada a mano'
}

// Reloj vinculado desde la web (tabla biometrico_dispositivo). Tiene prioridad sobre
// ZK_IP/ZK_PORT/ZK_COMM_KEY de backend/.env, que quedan como respaldo.
let linked = null
let linkedLoaded = false

/** Carga (o recarga) el reloj vinculado desde la base. */
export async function loadLinkedDevice() {
  try {
    const [row] = await query('SELECT ip, puerto, clave, serie, modelo, vinculado_at, vinculado_por FROM biometrico_dispositivo WHERE id = 1')
    linked = row ? { ip: row.ip, port: row.puerto, commKey: row.clave, serie: row.serie, modelo: row.modelo, vinculadoAt: row.vinculado_at, vinculadoPor: row.vinculado_por } : null
  } catch {
    linked = null // la migración 007 aún no se aplicó
  }
  linkedLoaded = true
  return linked
}
async function ensureLinkedLoaded() { if (!linkedLoaded) await loadLinkedDevice() }

export function getBiometricConfig(env = process.env) {
  const fechaInicio = (env.ZK_FECHA_INICIO || '').trim()
  return {
    ip: linked?.ip || (env.ZK_IP || '').trim(),
    port: linked?.port || Number(env.ZK_PORT) || 4370,
    commKey: linked ? Number(linked.commKey) || 0 : Number(env.ZK_COMM_KEY) || 0,
    serie: linked?.serie || null,
    origen: linked ? 'web' : (env.ZK_IP || '').trim() ? 'archivo' : null,
    syncMinutes: Math.max(1, Number(env.ZK_SYNC_MINUTOS) || 1),
    maxShiftHours: Math.max(1, Number(env.ZK_TURNO_MAX_HORAS) || 16),
    fechaInicio: /^\d{4}-\d{2}-\d{2}$/.test(fechaInicio) ? fechaInicio : null
  }
}

// Permite a las pruebas sustituir el reloj real por uno simulado.
let clientFactory = cfg => createZkClient({ ip: cfg.ip, port: cfg.port, commKey: cfg.commKey, ...(cfg.timeoutMs ? { timeoutMs: cfg.timeoutMs } : {}) })
export function setZkClientFactory(factory) {
  clientFactory = factory
}

const nowLocal = () => toLocalString(new Date())

async function saveDeviceUsers(users) {
  const rows = users.filter(u => u.codigo).map(u => [u.codigo.slice(0, 20), (u.nombre || '').slice(0, 100) || null])
  if (!rows.length) return
  await query(
    'INSERT INTO biometrico_usuarios (codigo_usuario, nombre) VALUES ? ON DUPLICATE KEY UPDATE nombre = VALUES(nombre)',
    [rows]
  )
}

/** Guarda las marcaciones del reloj. Las ya guardadas se ignoran. Devuelve cuántas son nuevas. */
async function saveRecords(records, cfg) {
  let inserted = 0
  for (let i = 0; i < records.length; i += 500) {
    const rows = records.slice(i, i + 500).map(r => {
      const beforeStart = cfg.fechaInicio && r.fechaHora.slice(0, 10) < cfg.fechaInicio
      return [
        r.codigo.slice(0, 20), r.fechaHora, r.tipoVerificacion, r.estadoReloj, DEVICE,
        beforeStart ? 1 : 0, beforeStart ? OBS.BEFORE_START : null
      ]
    })
    const res = await query(
      `INSERT IGNORE INTO marcaciones_biometrico
        (codigo_usuario, fecha_hora, tipo_verificacion, estado_reloj, dispositivo, procesada, observacion)
       VALUES ?`,
      [rows]
    )
    inserted += res.affectedRows || 0
  }
  return inserted
}

async function markPunches(ids, { procesada, observacion = null, trabajadorId = null, asistenciaId = null }) {
  if (!ids.length) return
  await query(
    `UPDATE marcaciones_biometrico
     SET procesada = ?, observacion = ?, trabajador_id = COALESCE(?, trabajador_id), asistencia_id = COALESCE(?, asistencia_id)
     WHERE id IN (?)`,
    [procesada ? 1 : 0, observacion, trabajadorId, asistenciaId, ids]
  )
}

/** Crea o actualiza la asistencia de un turno. Devuelve 1 si cambió algo. */
async function applyShift(worker, shift) {
  const entrada = shift.entrada.fechaHora
  const salida = shift.salida?.fechaHora || null
  const fecha = entrada.slice(0, 10)
  const minutos = salida ? localToMinutes(salida) - localToMinutes(entrada) : 0
  const estado = !salida ? 'Incompleta' : minutos >= MIN_FULL_SHIFT ? 'Completa' : 'Revisar'
  const ids = [shift.entrada.id, shift.salida?.id].filter(Boolean)
  const closed = !shift.abierta

  try {
    await assertPeriodNotPaid(worker.id, fecha)
  } catch (err) {
    if (err.code !== 'PERIOD_LOCKED') throw err
    await markPunches(ids, { procesada: true, observacion: OBS.PERIOD_PAID, trabajadorId: worker.id })
    return 0
  }

  const existing = await query(
    `SELECT id, origen, DATE_FORMAT(bio_salida, '%Y-%m-%d %H:%i:%s') AS bio_salida, estado
     FROM asistencias WHERE trabajador_id = ? AND bio_entrada = ? LIMIT 1`,
    [worker.id, entrada]
  )

  let asistenciaId
  let changed = 0
  if (existing.length) {
    const row = existing[0]
    if (row.origen !== 'BIOMETRICO') {
      await markPunches(ids, { procesada: true, observacion: OBS.MANUAL_EDITED, trabajadorId: worker.id, asistenciaId: row.id })
      return 0
    }
    asistenciaId = row.id
    if ((row.bio_salida || null) !== salida || row.estado !== estado) {
      // Al cerrar el turno, la salida no puede cruzarse con otra asistencia.
      if (await findOverlappingAttendance(worker.id, fecha, entrada.slice(11), salida && salida.slice(11), { excludeId: row.id })) {
        await markPunches(ids, { procesada: true, observacion: OBS.OVERLAP, trabajadorId: worker.id, asistenciaId: row.id })
        return 0
      }
      await query(
        `UPDATE asistencias SET hora_salida = ?, minutos_trabajados = ?, estado = ?, bio_salida = ? WHERE id = ?`,
        [salida ? salida.slice(11) : null, minutos, estado, salida, asistenciaId]
      )
      changed = 1
    }
  } else {
    // Lo registrado a mano o importado tiene prioridad: el turno del reloj no
    // puede cruzarse con otra asistencia (sí puede haber varios turnos al día).
    if (await findOverlappingAttendance(worker.id, fecha, entrada.slice(11), salida && salida.slice(11))) {
      await markPunches(ids, { procesada: true, observacion: OBS.OVERLAP, trabajadorId: worker.id })
      return 0
    }
    const res = await query(
      `INSERT INTO asistencias
        (trabajador_id, fecha, hora_entrada, hora_salida, minutos_trabajados, observacion, estado, origen, bio_entrada, bio_salida)
       VALUES (?, ?, ?, ?, ?, 'Reloj biométrico', ?, 'BIOMETRICO', ?, ?)`,
      [worker.id, fecha, entrada.slice(11), salida ? salida.slice(11) : null, minutos, estado, entrada, salida]
    )
    asistenciaId = res.insertId
    changed = 1
  }

  // Un turno abierto deja su entrada pendiente: la salida puede llegar después.
  await markPunches(ids, { procesada: closed, trabajadorId: worker.id, asistenciaId })
  return changed
}

const addDaysIso = (iso, days) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Convierte en asistencias las marcaciones pendientes de trabajadores registrados (código = DNI). */
export async function processPendingPunches(cfg = getBiometricConfig(), now = nowLocal()) {
  const codes = (await query('SELECT DISTINCT codigo_usuario FROM marcaciones_biometrico WHERE procesada = 0')).map(r => r.codigo_usuario)
  if (!codes.length) return 0

  const workers = await query(
    "SELECT id, dni, estado, DATE_FORMAT(fecha_salida, '%Y-%m-%d') AS fecha_salida FROM trabajadores WHERE dni IN (?)",
    [codes]
  )
  const byDni = new Map(workers.map(w => [String(w.dni), w]))
  let changed = 0

  for (const code of codes) {
    const worker = byDni.get(code)
    if (!worker) continue // código desconocido: se muestra para registrar al trabajador

    let pending = await query(
      `SELECT id, DATE_FORMAT(fecha_hora, '%Y-%m-%d %H:%i:%s') AS fechaHora
       FROM marcaciones_biometrico WHERE codigo_usuario = ? AND procesada = 0 ORDER BY fecha_hora`,
      [code]
    )
    if (worker.estado !== 'Activo') {
      // De baja: sus marcaciones hasta el día de salida (y la salida de un turno
      // nocturno de ese día, a la mañana siguiente) se siguen procesando; las
      // posteriores quedan observadas.
      const limit = worker.fecha_salida ? `${addDaysIso(worker.fecha_salida, 1)} 12:00:00` : null
      const after = pending.filter(p => !limit || p.fechaHora >= limit)
      await markPunches(after.map(p => p.id), { procesada: true, observacion: OBS.INACTIVE, trabajadorId: worker.id })
      pending = pending.filter(p => limit && p.fechaHora < limit)
      if (!pending.length) continue
    }

    const prev = await query(
      `SELECT DATE_FORMAT(fecha_hora, '%Y-%m-%d %H:%i:%s') AS fechaHora
       FROM marcaciones_biometrico
       WHERE codigo_usuario = ? AND procesada = 1 AND fecha_hora <= ? AND (observacion IS NULL OR observacion <> ?)
       ORDER BY fecha_hora DESC LIMIT 1`,
      [code, pending[0].fechaHora, OBS.BEFORE_START]
    )

    const { shifts, duplicates } = pairPunches(pending, {
      previous: prev[0] || null,
      now,
      maxShiftHours: cfg.maxShiftHours
    })
    await markPunches(duplicates.map(p => p.id), { procesada: true, observacion: OBS.DUPLICATE, trabajadorId: worker.id })
    for (const shift of shifts) changed += await applyShift(worker, shift)
  }
  return changed
}

let running = null

/** Lee el reloj y actualiza las asistencias. Si ya hay una sincronización en curso, espera esa. */
export function syncBiometric(triggeredBy = 'Automática') {
  if (!running) running = doSync(triggeredBy).finally(() => { running = null })
  return running
}

async function doSync(triggeredBy) {
  await ensureLinkedLoaded()
  let cfg = getBiometricConfig()
  if (!cfg.ip) throw httpError(503, 'Todavía no hay un reloj vinculado. Búscalo en "Relojes de asistencia" y vincúlalo.', 'ZK_NOT_CONFIGURED')

  const iniciada = nowLocal()
  const result = { leidas: 0, nuevas: 0, asistencias: 0, desfaseSegundos: null }
  try {
    let data
    try {
      data = await clientFactory(cfg).read()
    } catch (err) {
      // ¿El router le cambió la IP? Se busca el mismo reloj (por su número de serie) y se reintenta.
      const moved = err instanceof ZkDeviceError && err.code === 'ZK_UNREACHABLE' ? await relocateLinkedDevice() : null
      if (!moved) throw err
      cfg = getBiometricConfig()
      data = await clientFactory(cfg).read()
    }
    result.leidas = data.records.length
    if (data.deviceTime) result.desfaseSegundos = Math.round((data.deviceTime.getTime() - Date.now()) / 1000)
    await saveDeviceUsers(data.users)
    result.nuevas = await saveRecords(data.records, cfg)
    result.asistencias = await processPendingPunches(cfg)

    await query(
      `INSERT INTO biometrico_sincronizaciones
        (iniciada_at, finalizada_at, estado, disparada_por, marcaciones_leidas, marcaciones_nuevas, asistencias_actualizadas, desfase_reloj_segundos)
       VALUES (?, ?, 'OK', ?, ?, ?, ?, ?)`,
      [iniciada, nowLocal(), triggeredBy, result.leidas, result.nuevas, result.asistencias, result.desfaseSegundos]
    )
    return result
  } catch (err) {
    const message = err instanceof ZkDeviceError ? err.message : `Error al sincronizar: ${err.message}`
    await query(
      `INSERT INTO biometrico_sincronizaciones (iniciada_at, finalizada_at, estado, disparada_por, mensaje)
       VALUES (?, ?, 'ERROR', ?, ?)`,
      [iniciada, nowLocal(), triggeredBy, message.slice(0, 500)]
    ).catch(() => {})
    if (err instanceof ZkDeviceError) throw httpError(502, err.message, err.code)
    throw err
  }
}

/** Ajusta la hora del reloj a la del servidor. */
export async function adjustDeviceTime(currentUser = 'Admin RRHH') {
  const cfg = getBiometricConfig()
  if (!cfg.ip) throw httpError(503, 'El reloj biométrico no está configurado (falta ZK_IP en backend/.env).', 'ZK_NOT_CONFIGURED')
  const now = new Date()
  try {
    await clientFactory(cfg).setTime(now)
  } catch (err) {
    if (err instanceof ZkDeviceError) throw httpError(502, err.message, err.code)
    throw err
  }
  await query(
    `INSERT INTO historial_auditoria (tabla_afectada, registro_id, tipo_accion, valor_anterior, nuevo_valor, usuario)
     VALUES ('reloj_biometrico', 0, 'Ajuste de hora del reloj', NULL, ?, ?)`,
    [toLocalString(now), currentUser]
  )
  return { horaAjustada: toLocalString(now) }
}

export async function getBiometricStatus() {
  await ensureLinkedLoaded()
  const cfg = getBiometricConfig()
  const [last] = await query('SELECT * FROM biometrico_sincronizaciones ORDER BY id DESC LIMIT 1')
  const [lastOk] = await query("SELECT * FROM biometrico_sincronizaciones WHERE estado = 'OK' ORDER BY id DESC LIMIT 1")
  const [counts] = await query(
    `SELECT
       (SELECT COUNT(*) FROM marcaciones_biometrico) AS total,
       (SELECT COUNT(DISTINCT m.codigo_usuario) FROM marcaciones_biometrico m
          LEFT JOIN trabajadores t ON t.dni = m.codigo_usuario
          WHERE m.procesada = 0 AND t.id IS NULL) AS codigosDesconocidos,
       (SELECT COUNT(*) FROM marcaciones_biometrico WHERE procesada = 1 AND observacion IN (?, ?, ?, ?)) AS observadas`,
    [OBS.PERIOD_PAID, OBS.OVERLAP, OBS.MANUAL_EDITED, OBS.INACTIVE]
  )
  const mapSync = s => s && {
    iniciada: s.iniciada_at, finalizada: s.finalizada_at, estado: s.estado, disparadaPor: s.disparada_por,
    leidas: s.marcaciones_leidas, nuevas: s.marcaciones_nuevas, asistencias: s.asistencias_actualizadas,
    desfaseSegundos: s.desfase_reloj_segundos, mensaje: s.mensaje
  }
  const isCloud = process.env.DEPLOY_MODE === 'cloud'
  let admsDevices = []
  try { admsDevices = await listAdmsDevices() } catch { /* table may not exist yet */ }

  return {
    configurado: Boolean(cfg.ip) || admsDevices.length > 0,
    origen: cfg.origen,
    modoCloud: isCloud,
    vinculado: linked ? { serie: linked.serie, modelo: linked.modelo, vinculadoPor: linked.vinculadoPor } : null,
    direccion: cfg.ip ? `${cfg.ip}:${cfg.port}` : null,
    sincronizacionMinutos: cfg.syncMinutes,
    fechaInicio: cfg.fechaInicio,
    ultima: mapSync(last),
    ultimaExitosa: mapSync(lastOk),
    marcacionesTotales: Number(counts.total),
    codigosDesconocidos: Number(counts.codigosDesconocidos),
    observadas: Number(counts.observadas),
    admsDevices
  }
}

/** Códigos que marcan en el reloj pero no corresponden al DNI de ningún trabajador. */
export async function getUnknownCodes() {
  const rows = await query(
    `SELECT m.codigo_usuario AS codigo, u.nombre AS nombreEnReloj, COUNT(*) AS marcaciones,
            DATE_FORMAT(MIN(m.fecha_hora), '%Y-%m-%d %H:%i') AS primera,
            DATE_FORMAT(MAX(m.fecha_hora), '%Y-%m-%d %H:%i') AS ultima
     FROM marcaciones_biometrico m
     LEFT JOIN trabajadores t ON t.dni = m.codigo_usuario
     LEFT JOIN biometrico_usuarios u ON u.codigo_usuario = m.codigo_usuario
     WHERE m.procesada = 0 AND t.id IS NULL
     GROUP BY m.codigo_usuario, u.nombre
     ORDER BY MAX(m.fecha_hora) DESC`
  )
  return rows.map(r => ({ ...r, marcaciones: Number(r.marcaciones), pareceDni: /^\d{8}$/.test(r.codigo) }))
}

/** Marcaciones que no generaron asistencia por una regla (para revisión de RRHH). */
export async function getObservedPunches(limit = 100) {
  return await query(
    `SELECT m.id, m.codigo_usuario AS codigo, DATE_FORMAT(m.fecha_hora, '%Y-%m-%d %H:%i:%s') AS fechaHora, m.observacion,
            CONCAT(t.nombres, ' ', t.apellidos) AS trabajador
     FROM marcaciones_biometrico m
     LEFT JOIN trabajadores t ON t.id = m.trabajador_id
     WHERE m.procesada = 1 AND m.observacion IN (?, ?, ?, ?)
     ORDER BY m.fecha_hora DESC
     LIMIT ?`,
    [OBS.PERIOD_PAID, OBS.OVERLAP, OBS.MANUAL_EDITED, OBS.INACTIVE, Math.min(Number(limit) || 100, 500)]
  )
}

const QUICK_TIMEOUT_MS = 5000
let lastRelocation = 0

/** Ficha del reloj configurado (modelo, serie, capacidad...). Espera si hay una sincronización en curso. */
export async function getDeviceInfo() {
  await ensureLinkedLoaded()
  const cfg = getBiometricConfig()
  if (!cfg.ip) throw httpError(503, 'Todavía no hay un reloj vinculado.', 'ZK_NOT_CONFIGURED')
  if (running) await running.catch(() => {})
  try {
    const client = clientFactory({ ...cfg, timeoutMs: QUICK_TIMEOUT_MS })
    if (typeof client.info !== 'function') throw new ZkDeviceError('Este cliente no informa datos del reloj', 'ZK_PROTOCOL')
    return { direccion: `${cfg.ip}:${cfg.port}`, origen: cfg.origen, ...(await client.info()) }
  } catch (err) {
    if (err instanceof ZkDeviceError) throw httpError(502, err.message, err.code)
    throw err
  }
}

/** Intenta leer la ficha de un reloj probando las claves conocidas. Devuelve { info, clave } o null. */
async function readWithKnownKeys(ip, port, keys) {
  for (const key of [...new Set(keys)]) {
    try {
      const info = await clientFactory({ ip, port, commKey: key, timeoutMs: QUICK_TIMEOUT_MS }).info()
      return { info, clave: key }
    } catch (err) {
      if (!(err instanceof ZkDeviceError && err.code === 'ZK_AUTH_FAILED')) return null
    }
  }
  return null
}

/** Busca relojes en la red local, con su modelo y serie cuando se pueden leer, y marca el vinculado. */
export async function findDevicesOnNetwork() {
  await ensureLinkedLoaded()
  const cfg = getBiometricConfig()
  const result = await discoverDevices({ extra: cfg.ip ? [cfg.ip] : [] })
  const relojes = []
  for (const r of result.relojes) {
    const read = await readWithKnownKeys(r.ip, r.port, [cfg.commKey, 0])
    const serie = read?.info?.serie || null
    relojes.push({
      ip: r.ip,
      port: r.port,
      requiereClave: r.requiereClave,
      // Si no se pudo leer con las claves conocidas, al vincular se pedirá la clave.
      claveConocida: Boolean(read),
      modelo: read ? [read.info.nombre, read.info.plataforma].filter(Boolean).join(' · ') || null : null,
      serie,
      configurado: Boolean(cfg.ip) && (cfg.serie && serie ? cfg.serie === serie : r.ip === cfg.ip)
    })
  }
  return { redes: result.redes, relojes }
}

/**
 * Vincula un reloj encontrado en la red. Si no se envía clave, se prueban las conocidas
 * (la actual y 0). Comprueba la conexión antes de guardar.
 */
export async function linkDevice({ ip, port = 4370, clave } = {}, user) {
  await ensureLinkedLoaded()
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(String(ip || ''))) throw httpError(400, 'Dirección del reloj no válida', 'INVALID_IP')
  const puerto = Number(port) || 4370
  let read
  if (clave !== undefined && clave !== null && String(clave).trim() !== '') {
    const key = Number(clave)
    if (!Number.isInteger(key) || key < 0 || key > 999999) throw httpError(400, 'La clave de comunicación es un número (de 0 a 999999)', 'INVALID_KEY')
    try {
      read = { info: await clientFactory({ ip, port: puerto, commKey: key, timeoutMs: QUICK_TIMEOUT_MS }).info(), clave: key }
    } catch (err) {
      if (err instanceof ZkDeviceError && err.code === 'ZK_AUTH_FAILED') throw httpError(400, 'La clave de comunicación no es correcta.', 'ZK_AUTH_FAILED')
      if (err instanceof ZkDeviceError) throw httpError(502, err.message, err.code)
      throw err
    }
  } else {
    read = await readWithKnownKeys(ip, puerto, [getBiometricConfig().commKey, 0])
    if (!read) throw httpError(400, 'Este reloj pide su clave de comunicación.', 'ZK_KEY_REQUIRED')
  }

  const modelo = [read.info.nombre, read.info.plataforma].filter(Boolean).join(' · ') || null
  await query(
    `REPLACE INTO biometrico_dispositivo (id, ip, puerto, clave, serie, modelo, vinculado_at, vinculado_por)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)`,
    [ip, puerto, read.clave, read.info.serie || null, modelo, nowLocal(), user?.nombre || 'Administrador']
  )
  await loadLinkedDevice()
  // Primera sincronización en segundo plano.
  syncBiometric('Vinculación').catch(() => {})
  return { direccion: `${ip}:${puerto}`, ...read.info }
}

/** Desvincula el reloj (las marcaciones y asistencias ya guardadas se conservan). */
export async function unlinkDevice() {
  await query('DELETE FROM biometrico_dispositivo WHERE id = 1')
  await loadLinkedDevice()
  return { ok: true }
}

/**
 * Si el reloj vinculado no responde, lo busca en la red por su número de serie
 * (el router pudo darle otra IP). Como mucho una vez cada 10 minutos.
 */
async function relocateLinkedDevice() {
  if (!linked?.serie || Date.now() - lastRelocation < 10 * 60_000) return false
  lastRelocation = Date.now()
  const found = await discoverDevices()
  for (const r of found.relojes) {
    if (r.ip === linked.ip) continue
    const read = await readWithKnownKeys(r.ip, r.port, [linked.commKey])
    if (read?.info?.serie && read.info.serie === linked.serie) {
      await query('UPDATE biometrico_dispositivo SET ip = ?, puerto = ? WHERE id = 1', [r.ip, r.port])
      await loadLinkedDevice()
      console.log(`[Reloj] El reloj cambió de dirección: ahora está en ${r.ip}:${r.port}`)
      return true
    }
  }
  return false
}
