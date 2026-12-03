import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'

let srv, conn, pool, bio

// Reloj simulado en 192.168.1.50 con clave 1234 y serie ABC123.
async function fakeFactory() {
  const { ZkDeviceError } = await import('../src/services/zkClient.js')
  return cfg => ({
    async info() {
      if (cfg.ip !== '192.168.1.50') throw new ZkDeviceError('No se pudo conectar', 'ZK_UNREACHABLE')
      if (Number(cfg.commKey) !== 1234) throw new ZkDeviceError('Clave rechazada', 'ZK_AUTH_FAILED')
      return { nombre: 'MB460', plataforma: 'ZMM220', serie: 'ABC123', firmware: 'Ver 6.60', mac: null, fabricante: 'ZKTeco', usuarios: 3, marcaciones: 10, capacidadMarcaciones: 100000, hora: '2026-11-30 10:00:00' }
    },
    async read() { return { users: [], records: [], deviceTime: null } },
    async setTime() { return true }
  })
}

before(async () => {
  process.env.ZK_IP = '' // sin reloj en .env (dotenv no pisa variables ya definidas)
  await resetTestDatabase()
  conn = await testConnection()
  await seedBaseData(conn)
  ;({ default: pool } = await import('../src/config/db.js'))
  bio = await import('../src/services/biometricService.js')
  bio.setZkClientFactory(await fakeFactory())
  const { createApp } = await import('../src/app.js')
  srv = await startServer(createApp)
})

after(async () => {
  await srv?.close()
  await conn?.end()
  await pool?.end()
})

const admin = () => staffToken(1)

describe('Vincular el reloj desde la web (sin escribir IP en archivos)', () => {
  test('sin reloj vinculado, el estado lo indica', async () => {
    const res = await srv.call('GET', '/biometrico/estado', { token: admin() })
    assert.equal(res.body.data.configurado, false)
  })

  test('pide la clave si las conocidas no sirven, y rechaza una clave incorrecta', async () => {
    const noKey = await srv.call('POST', '/biometrico/vincular', { token: admin(), body: { ip: '192.168.1.50' } })
    assert.equal(noKey.status, 400)
    assert.equal(noKey.body.code, 'ZK_KEY_REQUIRED')
    const wrong = await srv.call('POST', '/biometrico/vincular', { token: admin(), body: { ip: '192.168.1.50', clave: '99' } })
    assert.equal(wrong.body.code, 'ZK_AUTH_FAILED')
  })

  test('con la clave correcta queda vinculado y guarda su serie', async () => {
    const res = await srv.call('POST', '/biometrico/vincular', { token: admin(), body: { ip: '192.168.1.50', clave: '1234' } })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(res.body.data.serie, 'ABC123')
    const [[row]] = await conn.query('SELECT ip, clave, serie, modelo FROM biometrico_dispositivo WHERE id = 1')
    assert.deepEqual([row.ip, row.clave, row.serie, row.modelo], ['192.168.1.50', 1234, 'ABC123', 'MB460 · ZMM220'])
    const status = await srv.call('GET', '/biometrico/estado', { token: admin() })
    assert.equal(status.body.data.configurado, true)
    assert.equal(status.body.data.origen, 'web')
    const info = await srv.call('GET', '/biometrico/dispositivo', { token: admin() })
    assert.equal(info.body.data.usuarios, 3)
  })

  test('solo el administrador puede vincular o desvincular', async () => {
    const res = await srv.call('POST', '/biometrico/vincular', { token: staffToken(2), body: { ip: '192.168.1.50', clave: '1234' } })
    assert.equal(res.status, 403)
  })

  test('desvincular deja el sistema sin reloj', async () => {
    const res = await srv.call('DELETE', '/biometrico/vincular', { token: admin() })
    assert.equal(res.status, 200)
    const status = await srv.call('GET', '/biometrico/estado', { token: admin() })
    assert.equal(status.body.data.configurado, false)
  })
})
