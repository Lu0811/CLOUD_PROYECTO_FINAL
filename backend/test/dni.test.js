import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken, WORKER_DNI } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'

// apiperu.dev se simula: las pruebas no usan internet ni gastan consultas reales.
const FAKE_TOKEN = 'token-de-prueba-apiperu'
const realFetch = globalThis.fetch
let srv, conn, pool, toTitleCase, token
let apiCalls = []
let apiResponse = null

function mockApiPeru() {
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith('https://apiperu.dev/')) return realFetch(url, options)
    apiCalls.push({ url: String(url), options })
    if (apiResponse instanceof Error) throw apiResponse
    return new Response(JSON.stringify(apiResponse.body), { status: apiResponse.status })
  }
}

before(async () => {
  await resetTestDatabase()
  conn = await testConnection()
  await seedBaseData(conn)
  ;({ default: pool } = await import('../src/config/db.js'))
  ;({ toTitleCase } = await import('../src/services/dniService.js'))
  const { createApp } = await import('../src/app.js')
  srv = await startServer(createApp)
  token = staffToken(2)
})

after(async () => {
  globalThis.fetch = realFetch
  await srv?.close()
  await conn?.end()
  await pool?.end()
})

beforeEach(() => {
  process.env.APIPERU_TOKEN = FAKE_TOKEN
  apiCalls = []
  apiResponse = null
  mockApiPeru()
})

afterEach(() => { globalThis.fetch = realFetch })

const lookup = dni => srv.call('GET', `/dni/${dni}`, { token })

describe('Consulta de DNI', () => {
  test('exige sesión de personal', async () => {
    const res = await srv.call('GET', '/dni/12345678')
    assert.equal(res.status, 401)
  })

  test('rechaza un DNI que no tiene 8 dígitos sin consultar el servicio externo', async () => {
    for (const dni of ['1234567', '123456789', 'abcdefgh']) {
      const res = await lookup(dni)
      assert.equal(res.status, 400, dni)
      assert.equal(res.body.code, 'INVALID_DNI')
    }
    assert.equal(apiCalls.length, 0)
  })

  test('si el DNI ya está registrado avisa y no gasta una consulta', async () => {
    const res = await lookup(WORKER_DNI)
    assert.equal(res.status, 200)
    assert.equal(res.body.data.encontrado, false)
    assert.deepEqual(res.body.data.yaRegistrado, { id: '1', nombre: 'Ana Prueba', estado: 'Activo' })
    assert.equal(apiCalls.length, 0)
  })

  test('autocompleta con los datos de RENIEC en formato título', async () => {
    apiResponse = {
      status: 200,
      body: {
        success: true,
        data: {
          numero: '45678912', nombres: 'MARIA DEL PILAR', apellido_paterno: 'DE LA CRUZ',
          apellido_materno: 'QUISPE', direccion: '', direccion_completa: 'AV. LOS OLIVOS 123'
        }
      }
    }
    const res = await lookup('45678912')
    assert.equal(res.status, 200)
    assert.deepEqual(res.body.data, {
      dni: '45678912', encontrado: true, yaRegistrado: null,
      nombres: 'Maria del Pilar', apellidos: 'De la Cruz Quispe', direccion: 'AV. LOS OLIVOS 123'
    })
    assert.equal(apiCalls.length, 1)
    assert.equal(apiCalls[0].options.headers.Authorization, `Bearer ${FAKE_TOKEN}`)
    assert.deepEqual(JSON.parse(apiCalls[0].options.body), { dni: '45678912' })
  })

  test('DNI inexistente responde 404', async () => {
    apiResponse = { status: 200, body: { success: false, message: 'No se encontraron resultados' } }
    const res = await lookup('45678913')
    assert.equal(res.status, 404)
    assert.equal(res.body.code, 'DNI_NOT_FOUND')
  })

  test('token rechazado por el servicio: error claro y el token no se filtra', async () => {
    apiResponse = { status: 401, body: { success: false, message: 'No autorizado' } }
    const res = await lookup('45678914')
    assert.equal(res.status, 502)
    assert.equal(res.body.code, 'DNI_TOKEN_INVALID')
    assert.ok(!JSON.stringify(res.body).includes(FAKE_TOKEN))
  })

  test('límite de consultas alcanzado responde 429', async () => {
    apiResponse = { status: 429, body: { success: false } }
    const res = await lookup('45678915')
    assert.equal(res.status, 429)
    assert.equal(res.body.code, 'DNI_QUOTA_EXCEEDED')
  })

  test('sin internet responde 503 para completar a mano', async () => {
    apiResponse = new TypeError('fetch failed')
    const res = await lookup('45678916')
    assert.equal(res.status, 503)
    assert.equal(res.body.code, 'DNI_SERVICE_UNAVAILABLE')
  })

  test('sin APIPERU_TOKEN la consulta está desactivada', async () => {
    delete process.env.APIPERU_TOKEN
    const res = await lookup('45678917')
    assert.equal(res.status, 503)
    assert.equal(res.body.code, 'DNI_LOOKUP_DISABLED')
    assert.equal(apiCalls.length, 0)
  })

  test('formato título respeta las partículas de los apellidos', () => {
    assert.equal(toTitleCase('JOSÉ  LUIS'), 'José Luis')
    assert.equal(toTitleCase('DE LOS RÍOS DEL CASTILLO'), 'De los Ríos del Castillo')
    assert.equal(toTitleCase(''), '')
  })
})
