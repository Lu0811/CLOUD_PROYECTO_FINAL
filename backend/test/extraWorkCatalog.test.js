import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'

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

const create = body => srv.call('POST', '/extra-works/catalog', { token, body })

describe('Catálogo de trabajos extras: conceptos nuevos', () => {
  test('crea un concepto nuevo y queda en la lista', async () => {
    const res = await create({ nombre: '  Limpieza   de  techos ', precio: 85 })
    assert.equal(res.status, 201)
    assert.equal(res.body.data.nombre, 'Limpieza de techos')
    const list = await srv.call('GET', '/extra-works/catalog', { token })
    assert.ok(list.body.data.some(c => c.nombre === 'Limpieza de techos'))
  })

  test('no permite repetirlo aunque cambien mayúsculas, tildes o espacios', async () => {
    for (const nombre of ['limpieza de techos', 'LIMPIEZA DE TÉCHOS', 'Limpieza  de techos']) {
      const res = await create({ nombre, precio: 90 })
      assert.equal(res.status, 409, nombre)
      assert.equal(res.body.code, 'CATALOG_DUPLICATE')
      assert.equal(res.body.details.nombre, 'Limpieza de techos')
    }
  })

  test('valida nombre y monto, y exige sesión', async () => {
    assert.equal((await create({ nombre: 'x', precio: 10 })).status, 400)
    assert.equal((await create({ nombre: 'Pintura', precio: 0 })).status, 400)
    assert.equal((await create({ nombre: 'Pintura', precio: 10.555 })).status, 400)
    assert.equal((await srv.call('POST', '/extra-works/catalog', { body: { nombre: 'Pintura', precio: 10 } })).status, 401)
  })
})

describe('Catálogo de conceptos de descuento', () => {
  const createConcept = nombre => srv.call('POST', '/discounts/catalog', { token, body: { nombre } })

  test('trae los conceptos de siempre y permite crear uno nuevo', async () => {
    const list = await srv.call('GET', '/discounts/catalog', { token })
    assert.equal(list.status, 200)
    assert.ok(list.body.data.some(c => c.nombre === 'Adelanto de sueldo'))
    const res = await createConcept('  Pérdida de llaves ')
    assert.equal(res.status, 201)
    assert.equal(res.body.data.nombre, 'Pérdida de llaves')
  })

  test('no permite repetir un concepto existente', async () => {
    for (const nombre of ['adelanto de sueldo', 'ADELANTO  DE SUELDO', 'Perdida de llaves']) {
      const res = await createConcept(nombre)
      assert.equal(res.status, 409, nombre)
      assert.equal(res.body.code, 'CATALOG_DUPLICATE')
    }
  })

  test('un concepto nuevo usado al registrar un descuento queda en el catálogo', async () => {
    const res = await srv.call('POST', '/discounts', { token, body: { trabajador_id: 1, concepto: 'Multa de tránsito', monto: 50, fecha: '2026-01-10' } })
    assert.equal(res.status, 201)
    const list = await srv.call('GET', '/discounts/catalog', { token })
    assert.ok(list.body.data.some(c => c.nombre === 'Multa de tránsito'))
  })
})

describe('Catálogo de cargos', () => {
  test('crea un cargo nuevo y no permite repetirlo', async () => {
    const res = await srv.call('POST', '/cargos', { token, body: { nombre: ' Masajista  terapéutica ' } })
    assert.equal(res.status, 201)
    assert.equal(res.body.data.nombre, 'Masajista terapéutica')
    const dup = await srv.call('POST', '/cargos', { token, body: { nombre: 'MASAJISTA TERAPEUTICA' } })
    assert.equal(dup.status, 409)
    assert.equal(dup.body.code, 'CATALOG_DUPLICATE')
  })

  test('el cargo usado al registrar un trabajador queda en la lista', async () => {
    const res = await srv.call('POST', '/employees', {
      token, body: { dni: '81234567', nombres: 'Ana', apellidos: 'Prueba', cargo: 'Bañista', tipo_pago: 'SUELDO_FIJO', sueldo_inicial: 1200, fecha_ingreso: '2026-01-01' }
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    const list = await srv.call('GET', '/cargos', { token })
    assert.ok(list.body.data.some(c => c.nombre === 'Bañista'))
  })
})
