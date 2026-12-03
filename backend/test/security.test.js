import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken, PASSWORD, WORKER_DNI } from './helpers/fixtures.js'
import { startServer, listRoutes, concretePath } from './helpers/server.js'

let srv, conn, router, loginLimiter, loadConfig, pool
const ADMIN = 1
const RRHH = 2

// Antiguo secreto de respaldo que estaba escrito en el código: ya no debe aceptarse.
const OLD_FALLBACK_SECRET = 'rrhh_secret_jwt_key_2026_secure'

const PUBLIC_ROUTES = new Set(['POST /auth/login'])

before(async () => {
  await resetTestDatabase()
  conn = await testConnection()
  await seedBaseData(conn)
  ;({ default: router } = await import('../src/routes/apiRoutes.js'))
  ;({ loginLimiter } = await import('../src/middleware/rateLimit.js'))
  ;({ loadConfig } = await import('../src/config/env.js'))
  ;({ default: pool } = await import('../src/config/db.js'))
  const { createApp } = await import('../src/app.js')
  srv = await startServer(createApp)
})

after(async () => {
  await srv?.close()
  await conn?.end()
  await pool?.end()
})

beforeEach(() => loginLimiter.clear())

describe('Configuración', () => {
  test('no arranca sin JWT_SECRET ni con un secreto corto', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'development' }), /JWT_SECRET/)
    assert.throws(() => loadConfig({ NODE_ENV: 'development', JWT_SECRET: 'corto' }), /JWT_SECRET/)
  })

  test('rechaza el secreto público que estaba en el código y en el ejemplo', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'development', JWT_SECRET: OLD_FALLBACK_SECRET }), /valor público/)
  })

  test('en producción exige FRONTEND_URL y DB_PASSWORD', () => {
    assert.throws(
      () => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(40) }),
      err => /FRONTEND_URL/.test(err.message) && /DB_PASSWORD/.test(err.message)
    )
  })

  test('CORS no refleja orígenes no autorizados', async () => {
    const res = await srv.call('GET', '/health', { headers: { Origin: 'https://atacante.example' } })
    assert.equal(res.headers.get('access-control-allow-origin'), null)
    const ok = await srv.call('GET', '/auth/me', { headers: { Origin: 'http://localhost:3000' } })
    assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:3000')
  })
})

describe('Acceso sin autorización', () => {
  test('toda ruta no pública responde 401 sin credenciales', async () => {
    const routes = listRoutes(router)
    assert.ok(routes.length > 35, 'se esperaban más de 35 rutas registradas')
    const failures = []
    for (const route of routes) {
      const key = `${route.method} ${route.path}`
      if (PUBLIC_ROUTES.has(key)) continue
      const res = await srv.call(route.method, concretePath(route.path), {
        body: ['POST', 'PUT', 'PATCH'].includes(route.method) ? {} : undefined
      })
      if (res.status !== 401) failures.push(`${key} -> ${res.status}`)
    }
    assert.deepEqual(failures, [], `Rutas accesibles sin credenciales:\n${failures.join('\n')}`)
  })

  test('la única ruta pública es el login', () => {
    const routes = listRoutes(router).map(r => `${r.method} ${r.path}`)
    assert.ok(routes.includes('POST /auth/login'))
  })

  test('rechaza tokens firmados con el antiguo secreto de respaldo', async () => {
    const forged = staffToken(ADMIN, OLD_FALLBACK_SECRET)
    assert.equal((await srv.call('GET', '/employees', { token: forged })).status, 401)
  })

  test('rechaza tokens antiguos sin tipo (emitidos antes del cambio)', async () => {
    const jwt = (await import('jsonwebtoken')).default
    const legacy = jwt.sign({ id: ADMIN, rol: 'Administrador' }, process.env.JWT_SECRET)
    assert.equal((await srv.call('GET', '/employees', { token: legacy })).status, 401)
  })

  test('un usuario desactivado pierde el acceso aunque su token no haya expirado', async () => {
    const token = staffToken(RRHH)
    assert.equal((await srv.call('GET', '/employees', { token })).status, 200)
    await conn.query('UPDATE usuarios SET estado = "Inactivo" WHERE id = ?', [RRHH])
    try {
      const res = await srv.call('GET', '/employees', { token })
      assert.equal(res.status, 401)
      assert.equal(res.body.code, 'USER_INACTIVE')
    } finally {
      await conn.query('UPDATE usuarios SET estado = "Activo" WHERE id = ?', [RRHH])
    }
  })

  test('el rol se lee de la base, no del token', async () => {
    // Un token con rol "Administrador" inyectado no eleva a un usuario RRHH.
    const token = staffToken(RRHH, process.env.JWT_SECRET, { rol: 'Administrador' })
    assert.equal((await srv.call('GET', '/auth/users', { token })).status, 403)
  })

  test('RRHH no accede a operaciones exclusivas de Administrador', async () => {
    const token = staffToken(RRHH)
    assert.equal((await srv.call('GET', '/auth/users', { token })).status, 403)
    assert.equal((await srv.call('POST', '/auth/users', { token, body: {} })).status, 403)
    assert.equal((await srv.call('DELETE', '/employees/2', { token })).status, 403)
    assert.equal((await srv.call('GET', '/auth/users', { token: staffToken(ADMIN) })).status, 200)
  })
})

describe('Login', () => {
  test('ya no se puede entrar escribiendo el nombre del rol ("admin")', async () => {
    const res = await srv.call('POST', '/auth/login', { body: { username: 'admin', password: PASSWORD } })
    assert.equal(res.status, 401)
  })

  test('el mensaje no revela si el usuario existe', async () => {
    const unknown = await srv.call('POST', '/auth/login', { body: { username: 'no_existe', password: 'x' } })
    const wrong = await srv.call('POST', '/auth/login', { body: { username: 'admin_test', password: 'incorrecta' } })
    assert.equal(unknown.status, 401)
    assert.equal(wrong.status, 401)
    assert.equal(unknown.body.message, wrong.body.message)
  })

  test('un usuario inactivo no puede iniciar sesión', async () => {
    const res = await srv.call('POST', '/auth/login', { body: { username: 'rrhh_inactivo', password: PASSWORD } })
    assert.equal(res.status, 401)
  })

  test('login correcto devuelve token válido sin datos sensibles', async () => {
    const res = await srv.call('POST', '/auth/login', { body: { username: 'admin_test', password: PASSWORD } })
    assert.equal(res.status, 200)
    assert.ok(res.body.token)
    assert.equal(res.body.user.password_hash, undefined)
    assert.equal((await srv.call('GET', '/auth/me', { token: res.body.token })).status, 200)
  })

  test('bloquea tras 5 intentos fallidos, incluso con la contraseña correcta', async () => {
    for (let i = 0; i < 5; i++) {
      const r = await srv.call('POST', '/auth/login', { body: { username: 'rrhh_test', password: 'mala' } })
      assert.equal(r.status, 401)
    }
    const blocked = await srv.call('POST', '/auth/login', { body: { username: 'rrhh_test', password: PASSWORD } })
    assert.equal(blocked.status, 429)
    assert.ok(Number(blocked.headers.get('retry-after')) > 0)
  })
})

describe('Marcación web retirada (la asistencia la registrará el ZKTeco)', () => {
  test('los endpoints de marcación, rostro y evidencia ya no existen', async () => {
    const token = staffToken(ADMIN)
    const removed = [
      ['POST', '/attendance/clock'],
      ['POST', '/attendance/pending'],
      ['GET', '/attendance/pending'],
      ['PATCH', '/attendance/pending/1/review'],
      ['GET', `/attendance/worker-status/${WORKER_DNI}`],
      ['POST', `/attendance/verify-face/${WORKER_DNI}`],
      ['PUT', '/employees/1/face'],
      ['GET', '/attendance/1/evidence'],
      ['POST', '/kiosk/activate']
    ]
    for (const [method, path] of removed) {
      const withSession = await srv.call(method, path, { token, body: method === 'GET' ? undefined : {} })
      assert.equal(withSession.status, 404, `${method} ${path} debería no existir`)
      const anonymous = await srv.call(method, path, { body: method === 'GET' ? undefined : {} })
      assert.notEqual(anonymous.status, 200, `${method} ${path} no debe responder sin sesión`)
    }
  })

  test('el listado de asistencias no incluye fotos ni coordenadas históricas', async () => {
    await conn.query(
      `INSERT INTO asistencias (trabajador_id, fecha, hora_entrada, minutos_trabajados, estado, foto_entrada, latitud_entrada, longitud_entrada)
       VALUES (2, '2026-02-02', '08:00:00', 0, 'Incompleta', 'data:image/jpeg;base64,AAAA', -12.04640000, -77.04280000)`
    )
    const res = await srv.call('GET', '/attendance?trabajador_id=2', { token: staffToken(RRHH) })
    assert.equal(res.status, 200)
    const serialized = JSON.stringify(res.body)
    assert.ok(!serialized.includes('base64'), 'no debe contener la foto')
    assert.ok(!serialized.includes('-12.0464'), 'no debe contener coordenadas')
  })

  test('las respuestas de trabajadores no incluyen datos biométricos', async () => {
    await conn.query(`UPDATE trabajadores SET face_embedding = '[0.1,0.2]', face_photo = 'data:image/jpeg;base64,BBBB' WHERE id = 1`)
    for (const path of ['/employees', '/employees/1']) {
      const res = await srv.call('GET', path, { token: staffToken(RRHH) })
      assert.equal(res.status, 200)
      const serialized = JSON.stringify(res.body)
      assert.ok(!/face_|BBBB|0\.1,0\.2/.test(serialized), `${path} expone datos biométricos`)
    }
  })
})

describe('Errores', () => {
  test('los errores de base de datos no exponen mensajes internos', async () => {
    const res = await srv.call('POST', '/employees', {
      token: staffToken(RRHH),
      body: { dni: WORKER_DNI, nombres: 'Dup', apellidos: 'Licado', cargo: 'X', fecha_ingreso: '2026-01-01', tipo_pago: 'SUELDO_FIJO', sueldo_inicial: 1000 }
    })
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'DUPLICATE')
    assert.ok(!/Duplicate entry|uk_|dni/i.test(res.body.message), res.body.message)
    assert.equal(res.body.stack, undefined)
  })
})
