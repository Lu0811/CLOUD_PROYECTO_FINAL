// Casos encontrados en la revisión general del sistema (noviembre 2026).
import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'

let srv, conn, pool
const admin = () => staffToken(1)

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

async function newDebt(monto, fecha = '2026-03-10', trabajador = 1) {
  const [r] = await conn.query(
    `INSERT INTO descuentos (trabajador_id, concepto, monto, monto_amortizado, saldo_pendiente, fecha, estado)
     VALUES (?, 'Adelanto', ?, 0, ?, ?, 'APLICADO')`,
    [trabajador, monto, monto, fecha]
  )
  return r.insertId
}
const debt = async id => (await conn.query('SELECT monto_amortizado, saldo_pendiente, estado FROM descuentos WHERE id = ?', [id]))[0][0]

describe('Descuentos: pago en efectivo (amortizar)', () => {
  test('un pago parcial deja el saldo y la deuda sigue pendiente', async () => {
    const id = await newDebt(300)
    const res = await srv.call('PATCH', `/discounts/${id}/amortize`, { token: admin(), body: { monto: 100 } })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const d = await debt(id)
    assert.equal(Number(d.monto_amortizado), 100)
    assert.equal(Number(d.saldo_pendiente), 200)
    assert.equal(d.estado, 'APLICADO')
  })

  test('el pago del saldo completo la deja PAGADO y no se puede pagar de más', async () => {
    const id = await newDebt(150)
    const over = await srv.call('PATCH', `/discounts/${id}/amortize`, { token: admin(), body: { monto: 150.01 } })
    assert.equal(over.status, 400)
    const ok = await srv.call('PATCH', `/discounts/${id}/amortize`, { token: admin(), body: { monto: 150 } })
    assert.equal(ok.status, 200)
    assert.equal((await debt(id)).estado, 'PAGADO')
    const again = await srv.call('PATCH', `/discounts/${id}/amortize`, { token: admin(), body: { monto: 1 } })
    assert.equal(again.status, 409)
  })

  test('rechaza montos negativos, cero, texto o con más de 2 decimales', async () => {
    const id = await newDebt(80)
    for (const monto of [-50, 0, 'abc', 10.555, null]) {
      const res = await srv.call('PATCH', `/discounts/${id}/amortize`, { token: admin(), body: { monto } })
      assert.equal(res.status, 400, String(monto))
    }
    assert.equal(Number((await debt(id)).saldo_pendiente), 80)
  })

  test('una deuda arrastrada de un mes ya pagado sí se puede pagar en efectivo', async () => {
    const id = await newDebt(200, '2026-02-10')
    await conn.query(
      `INSERT INTO pagos (trabajador_id, mes, anio, frecuencia, periodo_inicio, periodo_fin, total, estado, fecha_pago)
       VALUES (1, 2, 2026, 'MENSUAL', '2026-02-01', '2026-02-28', 0, 'PAGADO', NOW())`
    )
    const res = await srv.call('PATCH', `/discounts/${id}/amortize`, { token: admin(), body: { monto: 50 } })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(Number((await debt(id)).saldo_pendiente), 150)
  })
})

describe('Descuentos: cambiar estado', () => {
  test('solo se puede anular (perdonar el saldo), no poner un estado cualquiera', async () => {
    const id = await newDebt(90)
    const bad = await srv.call('PATCH', `/discounts/${id}/status`, { token: admin(), body: { estado: 'PAGADO' } })
    assert.equal(bad.status, 400)
    const ok = await srv.call('PATCH', `/discounts/${id}/status`, { token: admin(), body: { estado: 'ANULADO' } })
    assert.equal(ok.status, 200)
    assert.equal((await debt(id)).estado, 'ANULADO')
  })

  test('no se anula una deuda que ya se pagó completa', async () => {
    const id = await newDebt(40)
    await srv.call('PATCH', `/discounts/${id}/amortize`, { token: admin(), body: { monto: 40 } })
    const res = await srv.call('PATCH', `/discounts/${id}/status`, { token: admin(), body: { estado: 'ANULADO' } })
    assert.equal(res.status, 409)
  })

  test('descuento inexistente → 404', async () => {
    assert.equal((await srv.call('PATCH', '/discounts/999999/amortize', { token: admin(), body: { monto: 5 } })).status, 404)
    assert.equal((await srv.call('PATCH', '/discounts/999999/status', { token: admin(), body: { estado: 'ANULADO' } })).status, 404)
  })
})

describe('Gratificación', () => {
  test('solo suma pagos confirmados (no cálculos viejos sin pagar)', async () => {
    await conn.query(
      `INSERT INTO pagos (trabajador_id, mes, anio, frecuencia, periodo_inicio, periodo_fin, pago_base, total, estado, fecha_pago) VALUES
        (2, 1, 2026, 'MENSUAL', '2026-01-01', '2026-01-31', 600, 600, 'PAGADO', NOW()),
        (2, 2, 2026, 'MENSUAL', '2026-02-01', '2026-02-28', 900, 900, 'CALCULADO', NULL)`
    )
    const res = await srv.call('GET', '/gratifications/worker/2?anio=2026&periodo=JULIO', { token: admin() })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(res.body.data.rows.find(r => r.mes === 'FEBRERO').pago_base_mes, 0)
    assert.equal(res.body.data.total, 100)
  })

  test('mes sin pago: cuenta también turnos cortos (menos de 7 h)', async () => {
    await conn.query(
      `INSERT INTO tarifas (trabajador_id, dias_aplicables, tarifa_por_hora, fecha_inicio) VALUES (2, 'Lunes - Domingo', 10, '2026-01-01')`
    ).catch(() => {})
    await conn.query(
      `INSERT INTO asistencias (trabajador_id, fecha, hora_entrada, hora_salida, minutos_trabajados, estado, origen) VALUES
        (2, '2026-03-02', '08:00', '12:00', 240, 'Revisar', 'MANUAL')`
    )
    const res = await srv.call('GET', '/gratifications/worker/2?anio=2026&periodo=JULIO', { token: admin() })
    const marzo = res.body.data.rows.find(r => r.mes === 'MARZO')
    assert.equal(marzo.horas_trabajadas, '04:00')
  })

  test('una gratificación pagada no cambia al recalcular', async () => {
    await conn.query("UPDATE gratificaciones SET estado = 'PAGADO', total = 123.45 WHERE trabajador_id = 2 AND anio = 2026 AND periodo = 'JULIO'")
    await conn.query(
      `INSERT INTO pagos (trabajador_id, mes, anio, frecuencia, periodo_inicio, periodo_fin, pago_base, total, estado, fecha_pago)
       VALUES (2, 4, 2026, 'MENSUAL', '2026-04-01', '2026-04-30', 6000, 6000, 'PAGADO', NOW())`
    )
    const calc = await srv.call('POST', '/gratifications/calculate', { token: admin(), body: { trabajador_id: 2, anio: 2026, periodo: 'JULIO' } })
    assert.equal(calc.status, 200, JSON.stringify(calc.body))
    assert.equal(calc.body.data.total, 123.45)
    const [[g]] = await conn.query("SELECT total FROM gratificaciones WHERE trabajador_id = 2 AND anio = 2026 AND periodo = 'JULIO'")
    assert.equal(Number(g.total), 123.45)
  })

  test('semestre o año inválidos → 400', async () => {
    assert.equal((await srv.call('GET', '/gratifications/worker/2?anio=2026&periodo=MAYO', { token: admin() })).status, 400)
    assert.equal((await srv.call('GET', '/gratifications/worker/2?anio=abc&periodo=JULIO', { token: admin() })).status, 400)
  })

  test('el monto en letras del recibo es correcto para cualquier monto', async () => {
    const { numberToWordsEs } = await import('../src/utils/numberToWords.js')
    assert.equal(numberToWordsEs(1116), 'UN MIL CIENTO DIECISÉIS CON 00/100')
    assert.equal(numberToWordsEs(745.5), 'SETECIENTOS CUARENTA Y CINCO CON 50/100')
    assert.equal(numberToWordsEs(21), 'VEINTIÚN CON 00/100')
    assert.equal(numberToWordsEs(100), 'CIEN CON 00/100')
    assert.equal(numberToWordsEs(2000.1), 'DOS MIL CON 10/100')
  })
})

describe('Asistencia: casos de borde', () => {
  const add = body => srv.call('POST', '/attendance', { token: admin(), body: { trabajador_id: 1, ...body } })

  test('turno que termina exactamente a medianoche cuenta sus horas', async () => {
    const res = await add({ fecha: '2026-05-04', hora_entrada: '16:00', hora_salida: '00:00' })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    const [[a]] = await conn.query("SELECT minutos_trabajados, estado FROM asistencias WHERE trabajador_id = 1 AND fecha = '2026-05-04'")
    assert.equal(a.minutos_trabajados, 480)
    assert.equal(a.estado, 'Completa')
  })

  test('no se registra antes de la fecha de ingreso (esas horas nunca se pagarían)', async () => {
    await conn.query("UPDATE trabajadores SET fecha_ingreso = '2026-04-01' WHERE id = 1")
    const res = await add({ fecha: '2026-03-31', hora_entrada: '08:00', hora_salida: '16:00' })
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'OUTSIDE_EMPLOYMENT')
    await conn.query("UPDATE trabajadores SET fecha_ingreso = '2026-01-01' WHERE id = 1")
  })

  test('a un trabajador de baja se le puede completar un día anterior a su salida, no uno posterior', async () => {
    await conn.query("UPDATE trabajadores SET estado = 'Inactivo', fecha_salida = '2026-05-20' WHERE id = 1")
    const before = await add({ fecha: '2026-05-19', hora_entrada: '08:00', hora_salida: '16:00' })
    assert.equal(before.status, 201, JSON.stringify(before.body))
    const afterRes = await add({ fecha: '2026-05-21', hora_entrada: '08:00', hora_salida: '16:00' })
    assert.equal(afterRes.status, 409)
    assert.equal(afterRes.body.code, 'OUTSIDE_EMPLOYMENT')
    await conn.query("UPDATE trabajadores SET estado = 'Activo', fecha_salida = NULL WHERE id = 1")
  })

  test('la importación de Excel aplica la misma regla por fila', async () => {
    await conn.query("UPDATE trabajadores SET fecha_ingreso = '2026-04-01' WHERE id = 1")
    const res = await srv.call('POST', '/attendance/bulk-import', {
      token: admin(),
      body: { records: [
        { fila: 2, dni: '70000001', fecha: '2026-03-15', hora_entrada: '08:00', hora_salida: '16:00' },
        { fila: 3, dni: '70000001', fecha: '2026-04-15', hora_entrada: '08:00', hora_salida: '16:00' }
      ] }
    })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const data = res.body.data || res.body
    assert.equal(data.imported, 1)
    assert.match(data.errors[0].error, /ingreso/)
    await conn.query("UPDATE trabajadores SET fecha_ingreso = '2026-01-01' WHERE id = 1")
  })

  test('tarifa de un día inexistente → 404; tarifa absurda → 400', async () => {
    assert.equal((await srv.call('PATCH', '/attendance/999999/rate', { token: admin(), body: { tarifa: 10 } })).status, 404)
    const [[a]] = await conn.query("SELECT id FROM asistencias WHERE trabajador_id = 1 LIMIT 1")
    assert.equal((await srv.call('PATCH', `/attendance/${a.id}/rate`, { token: admin(), body: { tarifa: -3 } })).status, 400)
  })
})

describe('Eliminar trabajador', () => {
  test('un trabajador recién creado (con sueldo y horario) se puede eliminar y no desactiva usuarios', async () => {
    const res = await srv.call('POST', '/employees', {
      token: admin(),
      body: {
        dni: '83456789', nombres: 'Borrar', apellidos: 'Prueba', cargo: 'Caja', tipo_pago: 'SUELDO_FIJO', sueldo_inicial: 1200,
        fecha_ingreso: '2026-02-01', horario: [{ dia: 'LUN', entrada: '08:00', salida: '16:00' }]
      }
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    const id = res.body.data?.id ?? res.body.id
    await conn.query('UPDATE usuarios SET trabajador_id = ? WHERE id = 2', [id])
    const del = await srv.call('DELETE', `/employees/${id}`, { token: admin() })
    assert.equal(del.status, 200, JSON.stringify(del.body))
    const [[u]] = await conn.query('SELECT estado, trabajador_id FROM usuarios WHERE id = 2')
    assert.equal(u.estado, 'Activo', 'el usuario del sistema no debe perder el acceso')
    assert.equal(u.trabajador_id, null)
  })
})

describe('Fecha de hoy en hora local', () => {
  test('a las 9 p. m. en Perú sigue siendo el mismo día', async () => {
    const { todayLocalIso } = await import('../src/utils/payPeriods.js')
    // 30/11/2026 21:30 local
    assert.equal(todayLocalIso(new Date(2026, 10, 30, 21, 30)), '2026-11-30')
    assert.equal(todayLocalIso(new Date(2026, 0, 1, 0, 5)), '2026-01-01')
  })
})
