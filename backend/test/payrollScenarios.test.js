import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'

// Casos de la vida real encadenados mes a mes: varias deudas, cobros parciales,
// deuda mayor que el sueldo, anulaciones y nuevos pagos. Al final se comprueba
// que los saldos cuadran con lo realmente cobrado.

let srv, conn, pool
const token = () => staffToken(1) // administrador (puede anular)
const ALL = ['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB', 'DOM']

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

const preview = (id, inicio, descuento) =>
  srv.call('GET', `/payroll/preview?trabajador_id=${id}&periodo_inicio=${inicio}${descuento !== undefined ? `&descuento=${descuento}` : ''}`, { token: token() })
const confirm = async (id, inicio, descuento) => {
  const pre = await preview(id, inicio, descuento)
  assert.equal(pre.status, 200, JSON.stringify(pre.body))
  const res = await srv.call('POST', '/payroll/confirm', {
    token: token(), body: { trabajador_id: id, periodo_inicio: inicio, descuento_aplicado: descuento, total_esperado: pre.body.data.neto }
  })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  return res.body.data
}
const debt = async (id, concepto) => {
  const [[d]] = await conn.query('SELECT monto, monto_amortizado, saldo_pendiente, estado FROM descuentos WHERE trabajador_id = ? AND concepto = ?', [id, concepto])
  return { monto: Number(d.monto), cobrado: Number(d.monto_amortizado), saldo: Number(d.saldo_pendiente), estado: d.estado }
}
async function addDays(workerId, fechas, minutos = 480) {
  for (const f of fechas) {
    await conn.query(
      `INSERT INTO asistencias (trabajador_id, fecha, hora_entrada, hora_salida, minutos_trabajados, estado) VALUES (?, ?, '08:00', ?, ?, 'Completa')`,
      [workerId, f, minutos === 480 ? '16:00' : '12:00', minutos]
    )
  }
}
const days = (ym, list) => list.map(d => `${ym}-${String(d).padStart(2, '0')}`)

/** Lo cobrado de cada deuda debe ser igual a la suma de lo descontado en pagos NO anulados. */
async function assertDebtsMatchPayments(workerId) {
  const [rows] = await conn.query(
    `SELECT d.id, d.concepto, d.monto, d.monto_amortizado, d.saldo_pendiente,
            COALESCE((SELECT SUM(a.monto) FROM pago_amortizaciones a JOIN pagos p ON p.id = a.pago_id
                      WHERE a.descuento_id = d.id AND p.anulado = 0 AND p.estado = 'PAGADO'), 0) AS cobrado_en_pagos
     FROM descuentos d WHERE d.trabajador_id = ? AND d.estado <> 'ANULADO'`,
    [workerId]
  )
  for (const r of rows) {
    assert.equal(Number(r.monto_amortizado), Number(r.cobrado_en_pagos), `"${r.concepto}": lo cobrado no cuadra con los pagos`)
    assert.equal(Number(r.saldo_pendiente), Number((Number(r.monto) - Number(r.monto_amortizado)).toFixed(2)), `"${r.concepto}": saldo mal calculado`)
  }
  // El total descontado en cada pago vigente es igual a lo amortizado en él.
  const [pays] = await conn.query(
    `SELECT p.id, p.descuentos, COALESCE((SELECT SUM(monto) FROM pago_amortizaciones WHERE pago_id = p.id), 0) AS amortizado
     FROM pagos p WHERE p.trabajador_id = ? AND p.anulado = 0 AND p.estado = 'PAGADO'`,
    [workerId]
  )
  for (const p of pays) assert.equal(Number(p.descuentos), Number(p.amortizado), `pago ${p.id}: descuento y amortizaciones no cuadran`)
}

describe('Escenario mensual: varias deudas a lo largo de los meses', () => {
  let id

  test('preparación: trabajador por horas (S/ 10/h, mensual) con deudas en distintas fechas', async () => {
    const res = await srv.call('POST', '/employees', {
      token: token(),
      body: { dni: '83000001', nombres: 'Caso', apellidos: 'Deudas', cargo: 'Limpieza', fecha_ingreso: '2026-01-01', tipo_pago: 'POR_HORAS', frecuencia_pago: 'MENSUAL', grupos_tarifa: [{ dias: ALL, tarifa: 10 }] }
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    id = res.body.data.id
    await addDays(id, days('2026-01', [5, 6, 7, 8, 9, 12, 13, 14, 15, 16])) // 80 h = S/ 800
    await addDays(id, days('2026-02', [2, 3, 4, 5, 6, 9, 10, 11, 12, 13])) // S/ 800
    await addDays(id, days('2026-03', [2, 3, 4, 5, 6])) // S/ 400
    await addDays(id, days('2026-04', [6])) // S/ 80
    const reg = (concepto, monto, fecha) => srv.call('POST', '/discounts', { token: token(), body: { trabajador_id: id, concepto, monto, fecha } })
    for (const [c, m, f] of [['Adelanto enero', 300, '2026-01-05'], ['Rotura enero', 200, '2026-01-20'], ['Préstamo febrero', 1000, '2026-02-10'], ['Error de registro', 100, '2026-03-15'], ['Adelanto abril', 50, '2026-04-20']]) {
      assert.equal((await reg(c, m, f)).status, 201)
    }
    const [[anul]] = await conn.query("SELECT id FROM descuentos WHERE trabajador_id = ? AND concepto = 'Error de registro'", [id])
    assert.equal((await srv.call('PATCH', `/discounts/${anul.id}/status`, { token: token(), body: { estado: 'ANULADO' } })).status, 200)
  })

  test('enero: solo cuentan las deudas hasta fin de mes; se cobra primero la más antigua', async () => {
    const pre = await preview(id, '2026-01-01')
    assert.equal(pre.body.data.bruto, 800)
    assert.equal(pre.body.data.descuentos.totalPendiente, 500) // el préstamo de febrero todavía no
    const paid = await confirm(id, '2026-01-01', 350)
    assert.equal(paid.neto, 450)
    assert.deepEqual(await debt(id, 'Adelanto enero'), { monto: 300, cobrado: 300, saldo: 0, estado: 'PAGADO' })
    assert.deepEqual(await debt(id, 'Rotura enero'), { monto: 200, cobrado: 50, saldo: 150, estado: 'APLICADO' })
  })

  test('febrero: la deuda (S/ 1,150) supera el bruto (S/ 800): como máximo se descuenta el bruto', async () => {
    const pre = await preview(id, '2026-02-01')
    assert.equal(pre.body.data.descuentos.totalPendiente, 1150)
    assert.equal(pre.body.data.descuentos.maximoAplicable, 800)
    const tooMuch = await preview(id, '2026-02-01', 900)
    assert.equal(tooMuch.status, 400)
    assert.equal(tooMuch.body.code, 'DISCOUNT_TOO_HIGH')
    const paid = await confirm(id, '2026-02-01', 800)
    assert.equal(paid.neto, 0) // nunca negativo
    assert.deepEqual(await debt(id, 'Rotura enero'), { monto: 200, cobrado: 200, saldo: 0, estado: 'PAGADO' })
    assert.deepEqual(await debt(id, 'Préstamo febrero'), { monto: 1000, cobrado: 650, saldo: 350, estado: 'APLICADO' })
  })

  test('marzo: el descuento anulado y el adelanto de abril no cuentan; se puede no descontar nada', async () => {
    const pre = await preview(id, '2026-03-01')
    assert.equal(pre.body.data.descuentos.totalPendiente, 350)
    const paid = await confirm(id, '2026-03-01', 0)
    assert.equal(paid.neto, 400)
    assert.equal((await debt(id, 'Préstamo febrero')).saldo, 350)
  })

  test('montos inválidos se rechazan: negativo y con más de 2 decimales', async () => {
    assert.equal((await preview(id, '2026-04-01', -5)).body.code, 'INVALID_DISCOUNT')
    assert.equal((await preview(id, '2026-04-01', 10.555)).body.code, 'INVALID_DISCOUNT')
  })

  test('no se puede registrar una deuda con fecha dentro de un mes ya pagado', async () => {
    const res = await srv.call('POST', '/discounts', { token: token(), body: { trabajador_id: id, concepto: 'Tarde', monto: 20, fecha: '2026-02-15' } })
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'PERIOD_LOCKED')
  })

  test('se anula febrero: sus cobros vuelven a la deuda; se paga de nuevo con otro monto', async () => {
    const [[feb]] = await conn.query("SELECT id FROM pagos WHERE trabajador_id = ? AND periodo_inicio = '2026-02-01' AND anulado = 0", [id])
    const res = await srv.call('POST', `/payroll/payments/${feb.id}/annul`, { token: token(), body: { motivo: 'Se descontó de más por error' } })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.deepEqual(await debt(id, 'Rotura enero'), { monto: 200, cobrado: 50, saldo: 150, estado: 'APLICADO' })
    assert.deepEqual(await debt(id, 'Préstamo febrero'), { monto: 1000, cobrado: 0, saldo: 1000, estado: 'APLICADO' })

    const paid = await confirm(id, '2026-02-01', 100)
    assert.equal(paid.neto, 700)
    assert.deepEqual(await debt(id, 'Rotura enero'), { monto: 200, cobrado: 150, saldo: 50, estado: 'APLICADO' })
    assert.equal((await debt(id, 'Préstamo febrero')).saldo, 1000)
  })

  test('abril: arrastra lo pendiente de todos los meses anteriores más el adelanto de abril', async () => {
    const pre = await preview(id, '2026-04-01')
    assert.equal(pre.body.data.descuentos.totalPendiente, 1100) // 50 + 1000 + 50
    assert.equal(pre.body.data.descuentos.maximoAplicable, 80) // el bruto de abril
    assert.deepEqual(pre.body.data.descuentos.pendientes.map(p => p.concepto), ['Rotura enero', 'Préstamo febrero', 'Adelanto abril'])
  })

  test('al final, cada deuda cuadra exactamente con lo cobrado en pagos vigentes', async () => {
    await assertDebtsMatchPayments(id)
  })
})

describe('Escenario semanal: extras, descuento y anulaciones en la misma semana', () => {
  let id
  const WEEK = '2026-03-16' // lunes

  test('preparación', async () => {
    const res = await srv.call('POST', '/employees', {
      token: token(),
      body: { dni: '83000002', nombres: 'Caso', apellidos: 'Semanal', cargo: 'Cocina', fecha_ingreso: '2026-01-01', tipo_pago: 'POR_HORAS', frecuencia_pago: 'SEMANAL', grupos_tarifa: [{ dias: ALL, tarifa: 8 }] }
    })
    id = res.body.data.id
    await addDays(id, ['2026-03-16', '2026-03-17', '2026-03-18']) // 24 h = S/ 192
    await conn.query(`INSERT INTO catalogo_trabajos_extras (id, nombre, precio_actual) VALUES (90, 'Limpieza de pozo', 100)`)
    for (const f of ['2026-03-18', '2026-03-19']) {
      assert.equal((await srv.call('POST', '/extra-works', { token: token(), body: { trabajador_id: id, trabajo_id: 90, fecha: f } })).status, 201)
    }
    const [[ex]] = await conn.query("SELECT id FROM registro_trabajos_extras WHERE trabajador_id = ? AND fecha = '2026-03-19'", [id])
    await srv.call('PATCH', `/extra-works/${ex.id}/status`, { token: token(), body: { estado: 'Anulado' } })
    // Deuda registrada a mitad de semana: entra en el pago de esa semana.
    await srv.call('POST', '/discounts', { token: token(), body: { trabajador_id: id, concepto: 'Uniforme', monto: 250, fecha: '2026-03-19' } })
  })

  test('el bruto suma solo el extra vigente; la deuda mayor se limita al bruto', async () => {
    const pre = await preview(id, WEEK)
    assert.equal(pre.body.data.base.importe, 192)
    assert.equal(pre.body.data.trabajosExtra.total, 100) // el anulado no cuenta
    assert.equal(pre.body.data.bruto, 292)
    assert.equal(pre.body.data.descuentos.maximoAplicable, 250)
    const paid = await confirm(id, WEEK, 120)
    assert.equal(paid.neto, 172)
    assert.equal((await debt(id, 'Uniforme')).saldo, 130)
  })

  test('el pago bloquea la semana: ya no se pueden agregar extras en esas fechas', async () => {
    const res = await srv.call('POST', '/extra-works', { token: token(), body: { trabajador_id: id, trabajo_id: 90, fecha: '2026-03-20' } })
    assert.equal(res.status, 409)
  })

  test('anular y volver a pagar dos veces deja todo cuadrado (sin cobros duplicados)', async () => {
    for (const monto of [250, 0]) {
      const [[p]] = await conn.query('SELECT id FROM pagos WHERE trabajador_id = ? AND periodo_inicio = ? AND anulado = 0', [id, WEEK])
      assert.equal((await srv.call('POST', `/payroll/payments/${p.id}/annul`, { token: token(), body: { motivo: 'Corrección de prueba' } })).status, 200)
      assert.equal((await debt(id, 'Uniforme')).saldo, 250)
      await confirm(id, WEEK, monto)
    }
    assert.equal((await debt(id, 'Uniforme')).saldo, 250) // el último pago no descontó nada
    const [[{ n }]] = await conn.query('SELECT COUNT(*) n FROM pagos WHERE trabajador_id = ? AND periodo_inicio = ?', [id, WEEK])
    assert.equal(Number(n), 3) // 2 anulados + 1 vigente
    const [[ex]] = await conn.query("SELECT estado FROM registro_trabajos_extras WHERE trabajador_id = ? AND fecha = '2026-03-18'", [id])
    assert.equal(ex.estado, 'Pagado')
    await assertDebtsMatchPayments(id)
  })
})

describe('Anular un pago antiguo cuando uno posterior ya terminó de cobrar la deuda', () => {
  let id

  test('enero cobra 100 y febrero cobra el resto (200): la deuda queda pagada', async () => {
    const res = await srv.call('POST', '/employees', {
      token: token(),
      body: { dni: '83000003', nombres: 'Caso', apellidos: 'Anulación', cargo: 'Caja', fecha_ingreso: '2026-01-01', tipo_pago: 'POR_HORAS', frecuencia_pago: 'MENSUAL', grupos_tarifa: [{ dias: ALL, tarifa: 10 }] }
    })
    id = res.body.data.id
    await addDays(id, days('2026-01', [5, 6, 7, 8, 9]))
    await addDays(id, days('2026-02', [2, 3, 4, 5, 6]))
    await addDays(id, days('2026-03', [2]))
    await srv.call('POST', '/discounts', { token: token(), body: { trabajador_id: id, concepto: 'Adelanto', monto: 300, fecha: '2026-01-10' } })
    await confirm(id, '2026-01-01', 100)
    await confirm(id, '2026-02-01', 200)
    assert.deepEqual(await debt(id, 'Adelanto'), { monto: 300, cobrado: 300, saldo: 0, estado: 'PAGADO' })
  })

  test('al anular enero, solo vuelven sus 100: la deuda pasa a "pendiente" con saldo 100', async () => {
    const [[jan]] = await conn.query("SELECT id FROM pagos WHERE trabajador_id = ? AND periodo_inicio = '2026-01-01' AND anulado = 0", [id])
    const res = await srv.call('POST', `/payroll/payments/${jan.id}/annul`, { token: token(), body: { motivo: 'Pago de enero mal calculado' } })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.deepEqual(await debt(id, 'Adelanto'), { monto: 300, cobrado: 200, saldo: 100, estado: 'APLICADO' })
    // El pago de febrero no se toca: sigue vigente con sus 200 cobrados.
    const [[feb]] = await conn.query("SELECT descuentos FROM pagos WHERE trabajador_id = ? AND periodo_inicio = '2026-02-01' AND anulado = 0", [id])
    assert.equal(Number(feb.descuentos), 200)
  })

  test('enero se vuelve a pagar: ofrece cobrar solo los 100 que faltan; marzo ya no tiene deuda', async () => {
    const pre = await preview(id, '2026-01-01')
    assert.equal(pre.body.data.descuentos.totalPendiente, 100)
    await confirm(id, '2026-01-01', 100)
    assert.deepEqual(await debt(id, 'Adelanto'), { monto: 300, cobrado: 300, saldo: 0, estado: 'PAGADO' })
    assert.equal((await preview(id, '2026-03-01')).body.data.descuentos.totalPendiente, 0)
    await assertDebtsMatchPayments(id)
  })
})

describe('Gratificación: el total se calcula una sola vez (sin céntimos de más)', () => {
  test('sueldo de S/ 1,300 los 6 meses → S/ 1,300.00 exactos (antes salía 1,300.02)', async () => {
    const res = await srv.call('POST', '/employees', {
      token: token(),
      body: { dni: '83000004', nombres: 'Caso', apellidos: 'Gratificación', cargo: 'Caja', fecha_ingreso: '2026-01-01', tipo_pago: 'SUELDO_FIJO', sueldo_inicial: 1300 }
    })
    const id = res.body.data.id
    for (let m = 1; m <= 6; m++) {
      await conn.query(
        `INSERT INTO pagos (trabajador_id, mes, anio, frecuencia, periodo_inicio, periodo_fin, pago_base, total, estado, fecha_pago)
         VALUES (?, ?, 2026, 'MENSUAL', ?, LAST_DAY(?), 1300, 1300, 'PAGADO', NOW())`,
        [id, m, `2026-0${m}-01`, `2026-0${m}-01`]
      )
    }
    const calc = await srv.call('POST', '/gratifications/calculate', { token: token(), body: { trabajador_id: id, anio: 2026, periodo: 'JULIO' } })
    assert.equal(calc.status, 200, JSON.stringify(calc.body))
    const [[g]] = await conn.query("SELECT total FROM gratificaciones WHERE trabajador_id = ? AND periodo = 'JULIO'", [id])
    assert.equal(Number(g.total), 1300)
  })
})

describe('Sueldo fijo que entra a mitad de mes: sugerencia, no descuento automático', () => {
  test('ingresa el 16/01: el pago sigue completo y se sugiere descontar lo proporcional', async () => {
    const res = await srv.call('POST', '/employees', {
      token: token(),
      body: { dni: '83000005', nombres: 'Caso', apellidos: 'Prorrateo', cargo: 'Caja', fecha_ingreso: '2026-01-16', tipo_pago: 'SUELDO_FIJO', sueldo_inicial: 1500 }
    })
    const pre = await preview(res.body.data.id, '2026-01-16')
    assert.equal(pre.status, 200, JSON.stringify(pre.body))
    assert.equal(pre.body.data.base.importe, 1500) // no se descuenta solo
    assert.deepEqual(pre.body.data.base.sugerencias.prorrateo, { dias: 16, proporcional: 800, sugerido: 700 })
  })
})
