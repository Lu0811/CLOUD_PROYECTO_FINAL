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

describe('Usuarios del sistema', () => {
  let created

  test('solo el administrador ve y crea usuarios', async () => {
    assert.equal((await srv.call('GET', '/auth/users', { token: rrhh() })).status, 403)
    const list = await srv.call('GET', '/auth/users', { token: admin() })
    assert.equal(list.status, 200)
    assert.ok(list.body.data.length >= 3)
  })

  test('crea un usuario vinculado a un trabajador con contraseña temporal', async () => {
    const res = await srv.call('POST', '/auth/users', {
      token: admin(), body: { nombre: 'Ana Prueba', username: 'ana.rrhh', rol: 'RRHH', trabajador_id: 1 }
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    created = res.body.data
    assert.ok(created.temporaryPassword.length >= 8)
    const [[row]] = await conn.query('SELECT trabajador_id, debe_cambiar_clave, email FROM usuarios WHERE id = ?', [created.id])
    assert.equal(row.trabajador_id, 1)
    assert.equal(row.debe_cambiar_clave, 1)
    assert.equal(row.email, null)
  })

  test('no repite usuario ni vincula dos usuarios al mismo trabajador', async () => {
    const dup = await srv.call('POST', '/auth/users', { token: admin(), body: { nombre: 'Otra', username: 'ANA.RRHH' } })
    assert.equal(dup.status, 409)
    const linked = await srv.call('POST', '/auth/users', { token: admin(), body: { nombre: 'Otra', username: 'otra', trabajador_id: 1 } })
    assert.equal(linked.status, 409)
    assert.equal(linked.body.code, 'WORKER_ALREADY_LINKED')
    const bad = await srv.call('POST', '/auth/users', { token: admin(), body: { nombre: 'Otra', username: 'con espacio' } })
    assert.equal(bad.status, 400)
  })

  test('con contraseña temporal solo puede cambiarla; después usa el sistema', async () => {
    const login = await srv.call('POST', '/auth/login', { body: { username: 'ana.rrhh', password: created.temporaryPassword } })
    assert.equal(login.status, 200, JSON.stringify(login.body))
    assert.equal(login.body.user.mustChangePassword, true)
    const token = login.body.token
    const blocked = await srv.call('GET', '/employees', { token })
    assert.equal(blocked.status, 403)
    assert.equal(blocked.body.code, 'PASSWORD_CHANGE_REQUIRED')
    assert.equal((await srv.call('GET', '/auth/me', { token })).status, 200)
    const same = await srv.call('PUT', '/auth/profile', { token, body: { password: created.temporaryPassword, currentPassword: created.temporaryPassword } })
    assert.equal(same.status, 400)
    const change = await srv.call('PUT', '/auth/profile', { token, body: { password: 'MiClaveNueva-2026', currentPassword: created.temporaryPassword } })
    assert.equal(change.status, 200, JSON.stringify(change.body))
    assert.equal((await srv.call('GET', '/employees', { token })).status, 200)
  })

  test('restablecer contraseña vuelve a exigir el cambio', async () => {
    const res = await srv.call('POST', `/auth/users/${created.id}/reset-password`, { token: admin() })
    assert.equal(res.status, 200)
    const login = await srv.call('POST', '/auth/login', { body: { username: 'ana.rrhh', password: res.body.data.temporaryPassword } })
    assert.equal(login.body.user.mustChangePassword, true)
  })

  test('no se puede desactivar a sí mismo ni quedarse sin administradores', async () => {
    const self = await srv.call('PATCH', '/auth/users/1/status', { token: admin(), body: { estado: 'Inactivo' } })
    assert.equal(self.status, 409)
    const demote = await srv.call('PATCH', '/auth/users/1/role', { token: admin(), body: { rol: 'RRHH' } })
    assert.equal(demote.status, 409)
    const off = await srv.call('PATCH', `/auth/users/${created.id}/status`, { token: admin(), body: { estado: 'Inactivo' } })
    assert.equal(off.status, 200)
    const login = await srv.call('POST', '/auth/login', { body: { username: 'ana.rrhh', password: 'MiClaveNueva-2026' } })
    assert.equal(login.status, 401)
  })
})

describe('Editar usuario', () => {
  test('crea con contraseña propia y edita nombre, usuario, rol y contraseña', async () => {
    const res = await srv.call('POST', '/auth/users', {
      token: admin(), body: { nombre: 'Carla Pérez', username: 'carla', password: 'Inicial-2026', rol: 'RRHH', debe_cambiar_clave: false }
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    const id = res.body.data.id
    const login = await srv.call('POST', '/auth/login', { body: { username: 'carla', password: 'Inicial-2026' } })
    assert.equal(login.body.user.mustChangePassword, false)

    const upd = await srv.call('PUT', `/auth/users/${id}`, {
      token: admin(), body: { nombre: 'Carla Pérez Soto', username: 'carla.perez', rol: 'Administrador', password: 'OtraClave-2026', debe_cambiar_clave: true }
    })
    assert.equal(upd.status, 200, JSON.stringify(upd.body))
    assert.equal(upd.body.data.nombre, 'Carla Pérez Soto')
    assert.equal(upd.body.data.username, 'carla.perez')
    assert.equal(upd.body.data.rol, 'Administrador')
    const login2 = await srv.call('POST', '/auth/login', { body: { username: 'carla.perez', password: 'OtraClave-2026' } })
    assert.equal(login2.status, 200)
    assert.equal(login2.body.user.mustChangePassword, true)
  })

  test('no permite un usuario repetido ni quitarse el rol a sí mismo', async () => {
    const dup = await srv.call('PUT', '/auth/users/2', { token: admin(), body: { username: 'admin_test' } })
    assert.equal(dup.status, 409)
    const self = await srv.call('PUT', '/auth/users/1', { token: admin(), body: { rol: 'RRHH' } })
    assert.equal(self.status, 409)
  })
})

describe('Eliminar usuario', () => {
  test('elimina un usuario; no a sí mismo; RRHH no puede', async () => {
    const res = await srv.call('POST', '/auth/users', { token: admin(), body: { nombre: 'Temporal Borrar', username: 'borrar', password: 'Clave-2026', rol: 'RRHH' } })
    const id = res.body.data.id
    assert.equal((await srv.call('DELETE', `/auth/users/${id}`, { token: rrhh() })).status, 403)
    const del = await srv.call('DELETE', `/auth/users/${id}`, { token: admin() })
    assert.equal(del.status, 200, JSON.stringify(del.body))
    const [[row]] = await conn.query('SELECT COUNT(*) n FROM usuarios WHERE id = ?', [id])
    assert.equal(row.n, 0)
    const self = await srv.call('DELETE', '/auth/users/1', { token: admin() })
    assert.equal(self.status, 409)
    assert.equal(self.body.code, 'SELF_DELETE')
  })
})
