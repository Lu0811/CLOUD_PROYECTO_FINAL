import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken, WORKER_DNI } from './helpers/fixtures.js'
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

const edit = (id, body) => srv.call('PUT', `/employees/${id}`, { token, body })

async function worker(id) {
  const [rows] = await conn.query('SELECT dni, nombres, apellidos, cargo, telefono, correo, direccion FROM trabajadores WHERE id = ?', [id])
  return rows[0]
}

describe('Editar trabajador', () => {
  test('actualiza los datos personales y deja constancia en la auditoría', async () => {
    const res = await edit(1, {
      dni: '71234567', nombres: '  Ana María ', apellidos: 'Prueba Ríos', cargo: 'Masajista',
      telefono: '999 111 222', correo: 'ana@test.local', direccion: 'Av. Siempre Viva 742'
    })
    assert.equal(res.status, 200)
    assert.deepEqual(await worker(1), {
      dni: '71234567', nombres: 'Ana María', apellidos: 'Prueba Ríos', cargo: 'Masajista',
      telefono: '999 111 222', correo: 'ana@test.local', direccion: 'Av. Siempre Viva 742'
    })

    const [audit] = await conn.query(
      "SELECT valor_anterior, nuevo_valor, usuario FROM historial_auditoria WHERE tabla_afectada = 'trabajadores' AND registro_id = 1 AND tipo_accion = 'Edición de datos del trabajador'"
    )
    assert.equal(audit.length, 1)
    assert.equal(JSON.parse(audit[0].valor_anterior).dni, WORKER_DNI)
    assert.equal(JSON.parse(audit[0].nuevo_valor).dni, '71234567')
    assert.equal(audit[0].usuario, 'RRHH Prueba')
  })

  test('solo cambia lo enviado y permite vaciar los campos opcionales', async () => {
    const res = await edit(1, { telefono: '', correo: null })
    assert.equal(res.status, 200)
    const w = await worker(1)
    assert.equal(w.telefono, '')
    assert.equal(w.correo, 'ana@test.local')
    assert.equal(w.nombres, 'Ana María')
  })

  test('no permite dejar vacíos los datos obligatorios', async () => {
    for (const field of ['dni', 'nombres', 'apellidos', 'cargo']) {
      const res = await edit(1, { [field]: '   ' })
      assert.equal(res.status, 400, field)
      assert.equal(res.body.code, 'MISSING_FIELDS', field)
    }
  })

  test('valida el formato del DNI y del correo', async () => {
    assert.equal((await edit(1, { dni: '1234' })).body.code, 'INVALID_DNI')
    assert.equal((await edit(1, { correo: 'no-es-correo' })).body.code, 'INVALID_EMAIL')
  })

  test('no permite usar el DNI de otro trabajador', async () => {
    const res = await edit(1, { dni: '70000002' })
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'DNI_DUPLICATE')
    assert.equal((await worker(1)).dni, '71234567')
  })

  test('sin cambios no registra auditoría', async () => {
    const [[before]] = await conn.query('SELECT COUNT(*) AS n FROM historial_auditoria')
    const res = await edit(1, { nombres: 'Ana María', cargo: 'Masajista' })
    assert.equal(res.status, 200)
    const [[afterCount]] = await conn.query('SELECT COUNT(*) AS n FROM historial_auditoria')
    assert.equal(afterCount.n, before.n)
  })

  test('trabajador inexistente responde 404', async () => {
    const res = await edit(9999, { nombres: 'Nadie' })
    assert.equal(res.status, 404)
  })
})

describe('Horario fijo (sueldo fijo)', () => {
  let id
  test('se registra al dar de alta y se puede consultar', async () => {
    const res = await srv.call('POST', '/employees', {
      token: staffToken(2),
      body: {
        dni: '82345678', nombres: 'Rita', apellidos: 'Horario', cargo: 'Caja', tipo_pago: 'SUELDO_FIJO', sueldo_inicial: 1300,
        fecha_ingreso: '2026-02-01',
        horario: [{ dia: 'LUN', entrada: '08:00', salida: '16:00' }, { dia: 'SAB', entrada: '22:00', salida: '06:00' }]
      }
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    id = res.body.data.id
    const sch = await srv.call('GET', `/employees/${id}/work-schedule`, { token: staffToken(2) })
    assert.deepEqual(sch.body.data.dias.map(d => [d.dia, d.entrada, d.salida]), [['LUN', '08:00', '16:00'], ['SAB', '22:00', '06:00']])
    assert.equal(sch.body.data.desde, '2026-02-01')
  })

  test('un cambio aplica desde una fecha y conserva el anterior', async () => {
    const res = await srv.call('PUT', `/employees/${id}/work-schedule`, {
      token: staffToken(2), body: { fecha_inicio: '2026-03-01', dias: [{ dia: 'MAR', entrada: '09:00', salida: '17:00' }] }
    })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.deepEqual(res.body.data.dias.map(d => d.dia), ['MAR'])
    const [rows] = await conn.query("SELECT dia_semana, DATE_FORMAT(fecha_fin_vigencia, '%Y-%m-%d') fin FROM horarios WHERE trabajador_id = ? AND dia_semana = 'LUNES'", [id])
    assert.equal(rows[0].fin, '2026-02-28')
  })

  test('rechaza horas inválidas y trabajadores por horas', async () => {
    const bad = await srv.call('PUT', `/employees/${id}/work-schedule`, {
      token: staffToken(2), body: { fecha_inicio: '2026-04-01', dias: [{ dia: 'LUN', entrada: '08:00', salida: '08:00' }] }
    })
    assert.equal(bad.status, 400)
    assert.equal(bad.body.code, 'INVALID_SCHEDULE')
  })
})
