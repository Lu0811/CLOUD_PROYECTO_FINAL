import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken, WORKER_DNI } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'

// El reloj real se sustituye por uno simulado: estas pruebas no usan la red.
const OTHER_DNI = '70000002'
let srv, conn, pool, bio, token, adminToken
let device // estado del reloj simulado

function fakeFactory() {
  return () => ({
    async read() {
      if (device.fail) {
        const { ZkDeviceError } = await import('../src/services/zkClient.js')
        throw new ZkDeviceError('No se pudo conectar con el reloj en 10.0.0.9:4370.', 'ZK_UNREACHABLE')
      }
      return { users: device.users, records: device.records, deviceTime: device.time }
    },
    async setTime(date) {
      device.time = date
      device.setTimeCalls++
      return true
    }
  })
}
const punch = (codigo, fechaHora) => ({ codigo, fechaHora, tipoVerificacion: 15, estadoReloj: 0 })

async function asistencias(trabajadorId) {
  const [rows] = await conn.query(
    `SELECT DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha, TIME_FORMAT(hora_entrada, '%H:%i') AS entrada,
            TIME_FORMAT(hora_salida, '%H:%i') AS salida, minutos_trabajados AS minutos, estado, origen
     FROM asistencias WHERE trabajador_id = ? ORDER BY fecha, hora_entrada`,
    [trabajadorId]
  )
  return rows
}
const sync = () => srv.call('POST', '/biometrico/sincronizar', { token })

before(async () => {
  await resetTestDatabase()
  conn = await testConnection()
  await seedBaseData(conn)
  ;({ default: pool } = await import('../src/config/db.js'))
  bio = await import('../src/services/biometricService.js')
  bio.setZkClientFactory(fakeFactory())
  const { createApp } = await import('../src/app.js')
  srv = await startServer(createApp)
  token = staffToken(2)
  adminToken = staffToken(1)
})

after(async () => {
  await srv?.close()
  await conn?.end()
  await pool?.end()
})

beforeEach(async () => {
  process.env.ZK_IP = '10.0.0.9'
  delete process.env.ZK_FECHA_INICIO
  device = { users: [{ codigo: WORKER_DNI, nombre: 'Ana' }], records: [], time: new Date(), fail: false, setTimeCalls: 0 }
  await conn.query('DELETE FROM asistencias')
  await conn.query('DELETE FROM marcaciones_biometrico')
  await conn.query('DELETE FROM biometrico_sincronizaciones')
  await conn.query('DELETE FROM pagos')
  await conn.query("UPDATE trabajadores SET estado = 'Activo', fecha_salida = NULL")
})

describe('Reloj biométrico: sincronización', () => {
  test('crea asistencias, incluido un turno que pasa la medianoche', async () => {
    device.records = [
      punch(WORKER_DNI, '2026-03-02 08:00:00'), punch(WORKER_DNI, '2026-03-02 17:00:00'),
      punch(WORKER_DNI, '2026-03-03 18:00:00'), punch(WORKER_DNI, '2026-03-04 02:00:00')
    ]
    const res = await sync()
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.data, { leidas: 4, nuevas: 4, asistencias: 2, desfaseSegundos: res.body.data.desfaseSegundos })
    assert.deepEqual(await asistencias(1), [
      { fecha: '2026-03-02', entrada: '08:00', salida: '17:00', minutos: 540, estado: 'Completa', origen: 'BIOMETRICO' },
      { fecha: '2026-03-03', entrada: '18:00', salida: '02:00', minutos: 480, estado: 'Completa', origen: 'BIOMETRICO' }
    ])
  })

  test('sincronizar varias veces no duplica nada', async () => {
    device.records = [punch(WORKER_DNI, '2026-03-02 08:00:00'), punch(WORKER_DNI, '2026-03-02 17:00:00')]
    await sync()
    const again = await sync()
    assert.equal(again.body.data.nuevas, 0)
    assert.equal(again.body.data.asistencias, 0)
    assert.equal((await asistencias(1)).length, 1)
  })

  test('un turno abierto se completa cuando llega la salida en otra sincronización', async () => {
    const now = new Date()
    const pad = n => String(n).padStart(2, '0')
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    const hace = h => {
      const d = new Date(now.getTime() - h * 3600_000)
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`
    }
    device.records = [punch(WORKER_DNI, hace(3))]
    await sync()
    let rows = await asistencias(1)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].salida, null)
    assert.equal(rows[0].estado, 'Incompleta')

    device.records.push(punch(WORKER_DNI, hace(0.5)))
    await sync()
    rows = await asistencias(1)
    assert.equal(rows.length, 1, 'actualiza el mismo turno, no crea otro')
    assert.notEqual(rows[0].salida, null)
    assert.equal(rows[0].minutos, 150)
    assert.ok(today)
  })

  test('las repeticiones se descartan y quedan anotadas', async () => {
    device.records = [
      punch(WORKER_DNI, '2026-03-02 08:00:00'), punch(WORKER_DNI, '2026-03-02 08:01:00'),
      punch(WORKER_DNI, '2026-03-02 17:00:00')
    ]
    await sync()
    assert.equal((await asistencias(1))[0].salida, '17:00')
    const [[dup]] = await conn.query("SELECT observacion FROM marcaciones_biometrico WHERE fecha_hora = '2026-03-02 08:01:00'")
    assert.equal(dup.observacion, bio.OBS.DUPLICATE)
  })

  test('no modifica un período ya pagado', async () => {
    await conn.query(
      `INSERT INTO pagos (trabajador_id, mes, anio, frecuencia, periodo_inicio, periodo_fin, pago_base, total, estado, fecha_pago)
       VALUES (1, 3, 2026, 'MENSUAL', '2026-03-01', '2026-03-31', 100, 100, 'PAGADO', NOW())`
    )
    device.records = [punch(WORKER_DNI, '2026-03-02 08:00:00'), punch(WORKER_DNI, '2026-03-02 17:00:00')]
    await sync()
    assert.equal((await asistencias(1)).length, 0)
    const observed = await srv.call('GET', '/biometrico/observadas', { token })
    assert.equal(observed.body.data.length, 2)
    assert.equal(observed.body.data[0].observacion, bio.OBS.PERIOD_PAID)
  })

  test('respeta una asistencia registrada a mano ese día', async () => {
    await conn.query(
      `INSERT INTO asistencias (trabajador_id, fecha, hora_entrada, hora_salida, minutos_trabajados, estado)
       VALUES (1, '2026-03-02', '09:00:00', '18:00:00', 540, 'Completa')`
    )
    device.records = [punch(WORKER_DNI, '2026-03-02 08:00:00'), punch(WORKER_DNI, '2026-03-02 17:00:00')]
    await sync()
    const rows = await asistencias(1)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].entrada, '09:00')
    assert.equal(rows[0].origen, 'MANUAL')
  })

  test('si se corrige a mano (importación) un turno del reloj, la sincronización no lo pisa', async () => {
    const pad = n => String(n).padStart(2, '0')
    const hace = h => {
      const d = new Date(Date.now() - h * 3600_000)
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`
    }
    device.records = [punch(WORKER_DNI, hace(6))] // turno abierto
    await sync()
    await conn.query("UPDATE asistencias SET origen = 'IMPORTACION', hora_salida = NULL, observacion = 'Corregida' WHERE trabajador_id = 1")
    device.records.push(punch(WORKER_DNI, hace(1))) // llega la salida
    await sync()
    const rows = await asistencias(1)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].origen, 'IMPORTACION')
    assert.equal(rows[0].salida, null, 'no cambia la asistencia corregida')
    const [[obs]] = await conn.query("SELECT observacion FROM marcaciones_biometrico WHERE codigo_usuario = ? ORDER BY fecha_hora DESC LIMIT 1", [WORKER_DNI])
    assert.equal(obs.observacion, bio.OBS.MANUAL_EDITED)
  })

  test('se permiten dos turnos el mismo día si no se cruzan', async () => {
    await conn.query(
      `INSERT INTO asistencias (trabajador_id, fecha, hora_entrada, hora_salida, minutos_trabajados, estado)
       VALUES (1, '2026-03-02', '07:00:00', '11:00:00', 240, 'Revisar')`
    )
    device.records = [punch(WORKER_DNI, '2026-03-02 18:00:00'), punch(WORKER_DNI, '2026-03-02 22:00:00')]
    await sync()
    assert.deepEqual((await asistencias(1)).map(r => [r.entrada, r.salida, r.origen]), [
      ['07:00', '11:00', 'MANUAL'],
      ['18:00', '22:00', 'BIOMETRICO']
    ])
  })

  test('códigos que no son DNI de un trabajador se listan y no se pierden', async () => {
    device.users.push({ codigo: '5', nombre: 'Arce' }, { codigo: '71234567', nombre: 'Nueva' })
    device.records = [punch('5', '2026-03-02 08:00:00'), punch('71234567', '2026-03-02 08:00:00'), punch('71234567', '2026-03-02 16:00:00')]
    await sync()
    const res = await srv.call('GET', '/biometrico/codigos-desconocidos', { token })
    assert.deepEqual(res.body.data.map(c => [c.codigo, c.nombreEnReloj, c.marcaciones, c.pareceDni]), [
      ['71234567', 'Nueva', 2, true],
      ['5', 'Arce', 1, false]
    ])

    // Al registrar al trabajador con ese DNI, sus marcaciones se procesan solas.
    await conn.query(
      `INSERT INTO trabajadores (id, dni, nombres, apellidos, cargo, fecha_ingreso, tipo_pago, estado)
       VALUES (50, '71234567', 'Nueva', 'Persona', 'Masajes', '2026-01-01', 'POR_HORAS', 'Activo')`
    )
    await sync()
    assert.equal((await asistencias(50)).length, 1)
    await conn.query('DELETE FROM asistencias WHERE trabajador_id = 50')
    await conn.query('DELETE FROM trabajadores WHERE id = 50')
  })

  test('marcaciones anteriores a ZK_FECHA_INICIO se guardan pero se ignoran', async () => {
    process.env.ZK_FECHA_INICIO = '2026-03-10'
    device.records = [
      punch(WORKER_DNI, '2026-03-02 08:00:00'), punch(WORKER_DNI, '2026-03-02 17:00:00'),
      punch('3', '2026-03-05 08:00:00'),
      punch(WORKER_DNI, '2026-03-10 08:00:00'), punch(WORKER_DNI, '2026-03-10 17:00:00')
    ]
    await sync()
    assert.deepEqual((await asistencias(1)).map(r => r.fecha), ['2026-03-10'])
    const unknown = await srv.call('GET', '/biometrico/codigos-desconocidos', { token })
    assert.equal(unknown.body.data.length, 0)
  })

  test('trabajador dado de baja: sus marcaciones no generan asistencia', async () => {
    await conn.query("UPDATE trabajadores SET estado = 'Inactivo' WHERE id = 2")
    device.records = [punch(OTHER_DNI, '2026-03-02 08:00:00'), punch(OTHER_DNI, '2026-03-02 17:00:00')]
    await sync()
    assert.equal((await asistencias(2)).length, 0)
  })

  test('dado de baja: los días hasta su salida sí se registran (sincronización tardía)', async () => {
    await conn.query("UPDATE trabajadores SET estado = 'Inactivo', fecha_salida = '2026-03-03' WHERE id = 2")
    device.users.push({ codigo: OTHER_DNI, nombre: 'Beto' })
    device.records = [
      punch(OTHER_DNI, '2026-03-02 08:00:00'), punch(OTHER_DNI, '2026-03-02 17:00:00'),
      punch(OTHER_DNI, '2026-03-03 18:00:00'), punch(OTHER_DNI, '2026-03-04 02:00:00'), // turno nocturno del día de salida
      punch(OTHER_DNI, '2026-03-06 08:00:00'), punch(OTHER_DNI, '2026-03-06 17:00:00')
    ]
    await sync()
    assert.deepEqual((await asistencias(2)).map(r => `${r.fecha} ${r.entrada}-${r.salida}`), ['2026-03-02 08:00-17:00', '2026-03-03 18:00-02:00'])
    const [[obs]] = await conn.query("SELECT COUNT(*) AS n FROM marcaciones_biometrico WHERE codigo_usuario = ? AND observacion = ?", [OTHER_DNI, bio.OBS.INACTIVE])
    assert.equal(obs.n, 2)
  })

  test('si el reloj no responde: error claro y queda registrado en el estado', async () => {
    device.fail = true
    const res = await sync()
    assert.equal(res.status, 502)
    assert.equal(res.body.code, 'ZK_UNREACHABLE')
    const status = await srv.call('GET', '/biometrico/estado', { token })
    assert.equal(status.body.data.ultima.estado, 'ERROR')
    assert.match(status.body.data.ultima.mensaje, /No se pudo conectar/)
  })

  test('informa el desfase de hora del reloj y solo un administrador puede ajustarla', async () => {
    device.time = new Date(Date.now() + 5 * 3600_000)
    const res = await sync()
    assert.ok(Math.abs(res.body.data.desfaseSegundos - 5 * 3600) < 5)

    const denied = await srv.call('POST', '/biometrico/ajustar-hora', { token })
    assert.equal(denied.status, 403)
    assert.equal(device.setTimeCalls, 0)

    const ok = await srv.call('POST', '/biometrico/ajustar-hora', { token: adminToken })
    assert.equal(ok.status, 200)
    assert.equal(device.setTimeCalls, 1)
    assert.ok(Math.abs(device.time.getTime() - Date.now()) < 5000)
  })

  test('sin ZK_IP la sincronización avisa que no está configurada', async () => {
    delete process.env.ZK_IP
    const res = await sync()
    assert.equal(res.status, 503)
    assert.equal(res.body.code, 'ZK_NOT_CONFIGURED')
  })
})
