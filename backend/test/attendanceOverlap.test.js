import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken, WORKER_DNI } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'
import { shiftInterval, overlaps } from '../src/services/attendanceOverlap.js'

let srv, conn, pool, token

before(async () => {
  await resetTestDatabase()
  conn = await testConnection()
  await seedBaseData(conn)
  ;({ default: pool } = await import('../src/config/db.js'))
  const { createApp } = await import('../src/app.js')
  srv = await startServer(createApp)
  token = staffToken(2)
})

after(async () => {
  await srv?.close()
  await conn?.end()
  await pool?.end()
})

beforeEach(async () => {
  await conn.query('DELETE FROM asistencias')
  await conn.query('DELETE FROM control_tiempo')
  await conn.query('DELETE FROM pagos')
})

async function shifts() {
  const [rows] = await conn.query(
    `SELECT DATE_FORMAT(fecha, '%Y-%m-%d') AS fecha, TIME_FORMAT(hora_entrada, '%H:%i') AS e, TIME_FORMAT(hora_salida, '%H:%i') AS s, origen
     FROM asistencias WHERE trabajador_id = 1 ORDER BY fecha, hora_entrada`
  )
  return rows.map(r => `${r.fecha} ${r.e}-${r.s ?? '?'} ${r.origen}`)
}
const manual = body => srv.call('POST', '/attendance', { token, body: { trabajador_id: 1, ...body } })
const importRows = records => srv.call('POST', '/attendance/bulk-import', { token, body: { records } })

describe('Regla: los turnos de un trabajador no se cruzan', () => {
  test('intervalos: el turno nocturno termina al día siguiente', () => {
    const night = shiftInterval('2026-03-02', '22:00', '06:00')
    assert.equal(night.end - night.start, 8 * 60)
    assert.ok(overlaps(night, shiftInterval('2026-03-03', '05:00', '13:00')))
    assert.ok(!overlaps(night, shiftInterval('2026-03-03', '06:00', '14:00')), 'empezar justo cuando termina el otro no es cruce')
    assert.ok(overlaps(shiftInterval('2026-03-02', '08:00', null), shiftInterval('2026-03-02', '08:00', '17:00')))
  })

  test('registro manual: dos turnos el mismo día sí, cruzados no', async () => {
    assert.equal((await manual({ fecha: '2026-03-02', hora_entrada: '07:00', hora_salida: '11:00' })).status, 201)
    assert.equal((await manual({ fecha: '2026-03-02', hora_entrada: '18:00', hora_salida: '22:00' })).status, 201)
    const clash = await manual({ fecha: '2026-03-02', hora_entrada: '10:00', hora_salida: '12:00' })
    assert.equal(clash.status, 409)
    assert.equal(clash.body.code, 'ATTENDANCE_OVERLAP')
    assert.match(clash.body.message, /07:00–11:00/)
  })

  test('registro manual: un turno nocturno bloquea la mañana siguiente', async () => {
    await manual({ fecha: '2026-03-02', hora_entrada: '22:00', hora_salida: '06:00' })
    const res = await manual({ fecha: '2026-03-03', hora_entrada: '05:30', hora_salida: '13:00' })
    assert.equal(res.status, 409)
  })

  test('importación: nunca sobrescribe y explica cada fila rechazada', async () => {
    await manual({ fecha: '2026-03-02', hora_entrada: '08:00', hora_salida: '17:00' })
    const res = await importRows([
      { fila: 2, dni: WORKER_DNI, fecha: '2026-03-02', hora_entrada: '09:00', hora_salida: '18:00' }, // se cruza
      { fila: 3, dni: WORKER_DNI, fecha: '2026-03-02', hora_entrada: '19:00', hora_salida: '23:00' }, // segundo turno: ok
      { fila: 4, dni: WORKER_DNI, fecha: '2026-03-02', hora_entrada: '22:00', hora_salida: '23:30' }, // choca con la fila 3
      { fila: 5, dni: WORKER_DNI, fecha: '2026-03-03', hora_entrada: '25:00', hora_salida: '08:00' }, // hora inválida
      { fila: 6, dni: '99999999', fecha: '2026-03-03', hora_entrada: '08:00', hora_salida: '16:00' }  // DNI desconocido
    ])
    assert.equal(res.status, 200)
    assert.equal(res.body.imported, 1)
    assert.deepEqual(res.body.errors.map(e => [e.fila, e.code ?? null]), [
      [2, 'ATTENDANCE_OVERLAP'], [4, 'ATTENDANCE_OVERLAP'], [5, null], [6, null]
    ])
    assert.equal(res.body.errors[0].hora_entrada, '09:00', 'devuelve los datos de la fila para poder corregirla')
    assert.deepEqual(await shifts(), [
      '2026-03-02 08:00-17:00 MANUAL',
      '2026-03-02 19:00-23:00 IMPORTACION'
    ])
  })

  test('importación: período pagado se rechaza', async () => {
    await conn.query(
      `INSERT INTO pagos (trabajador_id, mes, anio, frecuencia, periodo_inicio, periodo_fin, pago_base, total, estado, fecha_pago)
       VALUES (1, 3, 2026, 'MENSUAL', '2026-03-01', '2026-03-31', 100, 100, 'PAGADO', NOW())`
    )
    const res = await importRows([{ dni: WORKER_DNI, fecha: '2026-03-10', hora_entrada: '08:00', hora_salida: '16:00' }])
    assert.equal(res.body.imported, 0)
    assert.match(res.body.errors[0].error, /período ya pagado/)
  })
})
