import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'

let srv, conn, pool
const token = () => staffToken(2)

before(async () => {
  await resetTestDatabase()
  conn = await testConnection()
  await seedBaseData(conn)
  ;({ default: pool } = await import('../src/config/db.js'))
  const { createApp } = await import('../src/app.js')
  srv = await startServer(createApp)
})

after(async () => {
  await srv?.close()
  await conn?.end()
  await pool?.end()
})

describe('Corregir asistencias a mano', () => {
  let id

  test('se agrega una asistencia que no marcó (sin salida queda incompleta)', async () => {
    const res = await srv.call('POST', '/attendance', { token: token(), body: { trabajador_id: 1, fecha: '2026-03-10', hora_entrada: '08:00' } })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    id = res.body.data.id
    assert.equal(res.body.data.estado, 'Incompleta')
  })

  test('se completa la salida olvidada: recalcula horas y estado, y queda en la auditoría', async () => {
    const noReason = await srv.call('PUT', `/attendance/${id}`, { token: token(), body: { hora_salida: '16:00' } })
    assert.equal(noReason.status, 400)
    assert.equal(noReason.body.code, 'REASON_REQUIRED')
    const res = await srv.call('PUT', `/attendance/${id}`, { token: token(), body: { hora_salida: '16:00', motivo: 'Olvidó marcar la salida' } })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const [[row]] = await conn.query('SELECT minutos_trabajados, estado, origen FROM asistencias WHERE id = ?', [id])
    assert.deepEqual([row.minutos_trabajados, row.estado, row.origen], [480, 'Completa', 'MANUAL'])
    const [[audit]] = await conn.query("SELECT nuevo_valor, usuario FROM historial_auditoria WHERE tabla_afectada = 'asistencias' AND registro_id = ? ORDER BY id DESC LIMIT 1", [id])
    assert.match(audit.nuevo_valor, /Olvidó marcar la salida/)
  })

  test('no permite cruzarse con otra asistencia, turnos imposibles ni fechas futuras', async () => {
    const other = await srv.call('POST', '/attendance', { token: token(), body: { trabajador_id: 1, fecha: '2026-03-10', hora_entrada: '18:00', hora_salida: '22:00' } })
    assert.equal(other.status, 201)
    const cross = await srv.call('PUT', `/attendance/${id}`, { token: token(), body: { hora_salida: '19:00', motivo: 'Se quedó más tiempo' } })
    assert.equal(cross.status, 409)
    assert.equal(cross.body.code, 'ATTENDANCE_OVERLAP')
    const same = await srv.call('PUT', `/attendance/${id}`, { token: token(), body: { hora_salida: '08:00', motivo: 'Prueba de error' } })
    assert.equal(same.status, 400)
    const future = await srv.call('POST', '/attendance', { token: token(), body: { trabajador_id: 1, fecha: '2099-01-01', hora_entrada: '08:00', hora_salida: '16:00' } })
    assert.equal(future.body.code, 'FUTURE_DATE')
  })

  test('en un período pagado no se puede corregir ni eliminar', async () => {
    await conn.query(`INSERT INTO pagos (trabajador_id, mes, anio, frecuencia, periodo_inicio, periodo_fin, pago_base, total, estado, fecha_pago)
                      VALUES (1, 3, 2026, 'MENSUAL', '2026-03-01', '2026-03-31', 100, 100, 'PAGADO', NOW())`)
    const upd = await srv.call('PUT', `/attendance/${id}`, { token: token(), body: { hora_salida: '15:00', motivo: 'Corrección tardía' } })
    assert.equal(upd.status, 409)
    assert.equal(upd.body.code, 'PERIOD_LOCKED')
    const del = await srv.call('DELETE', `/attendance/${id}`, { token: token(), body: { motivo: 'Registrada por error' } })
    assert.equal(del.status, 409)
    const list = await srv.call('GET', '/attendance?trabajador_id=1', { token: token() })
    assert.ok(list.body.data.every(a => a.locked === true))
    await conn.query('DELETE FROM pagos')
  })

  test('se elimina una asistencia registrada por error (con motivo)', async () => {
    const del = await srv.call('DELETE', `/attendance/${id}`, { token: token(), body: { motivo: 'Registrada por error' } })
    assert.equal(del.status, 200, JSON.stringify(del.body))
    const [[{ n }]] = await conn.query('SELECT COUNT(*) n FROM asistencias WHERE id = ?', [id])
    assert.equal(Number(n), 0)
  })
})
