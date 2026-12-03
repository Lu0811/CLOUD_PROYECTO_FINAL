import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'
import { toLocalString } from '../src/services/zkClient.js'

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

const summary = section => srv.call('GET', `/resumen/${section}`, { token })
const cardOf = (res, key) => res.body.data.tarjetas.find(t => t.key === key)

describe('Resumen por sección', () => {
  test('todas las secciones responden y exigen sesión', async () => {
    for (const s of ['asistencia', 'pagos', 'resumen-pago', 'descuentos', 'trabajos-extras', 'gratificaciones']) {
      const res = await summary(s)
      assert.equal(res.status, 200, s)
      assert.ok(res.body.data.tarjetas.length > 0, s)
    }
    assert.equal((await srv.call('GET', '/resumen/asistencia')).status, 401)
    assert.equal((await summary('no-existe')).status, 404)
  })

  test('asistencia: quién marcó hoy, quién está trabajando y quién no marcó', async () => {
    const now = toLocalString(new Date())
    const today = now.slice(0, 10)
    const twoHoursAgo = toLocalString(new Date(Date.now() - 2 * 3600_000))
    await conn.query(
      `INSERT INTO asistencias (trabajador_id, fecha, hora_entrada, hora_salida, minutos_trabajados, estado)
       VALUES (1, ?, ?, NULL, 0, 'Incompleta')`,
      [twoHoursAgo.slice(0, 10), twoHoursAgo.slice(11)]
    )
    const res = await summary('asistencia')
    assert.deepEqual(cardOf(res, 'trabajando').people.map(p => p.id), ['1'])
    assert.ok(!cardOf(res, 'no-marcaron').people.some(p => p.id === '1'), 'quien está trabajando no figura como "no marcó"')
    assert.ok(cardOf(res, 'no-marcaron').people.some(p => p.id === '2'))
    if (twoHoursAgo.slice(0, 10) === today) assert.equal(cardOf(res, 'marcaron').people[0].id, '1')
    await conn.query('DELETE FROM asistencias')
  })

  test('gratificación: pagadas X de Y trabajadores', async () => {
    const now = toLocalString(new Date())
    const year = Number(now.slice(0, 4))
    const periodo = Number(now.slice(5, 7)) <= 6 ? 'JULIO' : 'DICIEMBRE'
    await conn.query(
      `INSERT INTO gratificaciones (trabajador_id, anio, periodo, total, estado) VALUES (1, ?, ?, 500, 'PAGADO'), (2, ?, ?, 300, 'CALCULADO')`,
      [year, periodo, year, periodo]
    )
    const res = await summary('gratificaciones')
    const pagadas = cardOf(res, 'pagadas')
    assert.equal(pagadas.value, '1 de 2')
    assert.match(pagadas.hint, /S\/ 500\.00/)
    assert.deepEqual(cardOf(res, 'falta-pagar').people.map(p => [p.id, p.detalle]), [['2', 'Calculada · S/ 300.00']])
    await conn.query('DELETE FROM gratificaciones')
  })

  test('descuentos: saldo por cobrar por trabajador', async () => {
    await conn.query(
      `INSERT INTO descuentos (trabajador_id, concepto, monto, fecha, estado, monto_amortizado, saldo_pendiente)
       VALUES (2, 'Adelanto', 100, '2026-01-10', 'APLICADO', 40, 60), (2, 'Anulado', 50, '2026-01-10', 'ANULADO', 0, 50)`
    )
    const res = await summary('descuentos')
    const card = cardOf(res, 'por-cobrar')
    assert.equal(card.value, 1)
    assert.match(card.hint, /S\/ 60\.00/)
    await conn.query('DELETE FROM descuentos')
  })
})
