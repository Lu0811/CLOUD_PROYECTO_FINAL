import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'

let srv, conn, pool
const admin = () => staffToken(1)
const rrhh = () => staffToken(2)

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

describe('Datos de la empresa', () => {
  test('arranca con MI EMPRESA y sin RUC inventado', async () => {
    const res = await srv.call('GET', '/empresa', { token: rrhh() })
    assert.equal(res.status, 200)
    assert.equal(res.body.data.razonSocial, 'MI EMPRESA')
    assert.equal(res.body.data.ruc, '')
  })

  test('RRHH puede leerlos pero no cambiarlos', async () => {
    const res = await srv.call('PUT', '/empresa', { token: rrhh(), body: { razonSocial: 'Otra' } })
    assert.equal(res.status, 403)
  })

  test('valida razón social y RUC', async () => {
    const empty = await srv.call('PUT', '/empresa', { token: admin(), body: { razonSocial: ' ' } })
    assert.equal(empty.status, 400)
    for (const ruc of ['123', '30123456789', '2012345678A']) {
      const bad = await srv.call('PUT', '/empresa', { token: admin(), body: { razonSocial: 'Mi Empresa E.I.R.L.', ruc } })
      assert.equal(bad.status, 400, ruc)
      assert.equal(bad.body.code, 'INVALID_RUC')
    }
  })

  test('el administrador los guarda y queda en la auditoría', async () => {
    const res = await srv.call('PUT', '/empresa', {
      token: admin(),
      body: { razonSocial: '  Mi   Empresa E.I.R.L. ', nombreComercial: 'Mi Empresa', ruc: '20 123 456 789', direccion: 'Jr. Lima 123', telefono: '987 654 321' }
    })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(res.body.data.razonSocial, 'Mi Empresa E.I.R.L.')
    assert.equal(res.body.data.ruc, '20123456789')
    assert.ok(res.body.data.actualizadoPor)
    const again = await srv.call('GET', '/empresa', { token: rrhh() })
    assert.equal(again.body.data.direccion, 'Jr. Lima 123')
    const [[audit]] = await conn.query("SELECT COUNT(*) AS n FROM historial_auditoria WHERE tabla_afectada = 'empresa'")
    assert.equal(audit.n, 1)
  })

  test('se puede dejar el RUC en blanco', async () => {
    const res = await srv.call('PUT', '/empresa', { token: admin(), body: { razonSocial: 'Mi Empresa', ruc: '' } })
    assert.equal(res.status, 200)
    assert.equal(res.body.data.ruc, '')
  })
})
