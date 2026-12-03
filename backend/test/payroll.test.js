import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { seedBaseData, staffToken } from './helpers/fixtures.js'
import { startServer } from './helpers/server.js'

let srv, conn, pool
const token = () => staffToken(2) // RRHH

// Semana de prueba: lunes 16/03/2026 a domingo 22/03/2026
const WEEK = '2026-03-16'
const GROUPS = [
  { dias: ['LUN', 'MAR', 'MIE', 'JUE', 'VIE'], tarifa: 6 },
  { dias: ['SAB'], tarifa: 7.5 },
  { dias: ['DOM'], tarifa: 9 }
]
let hourlyId, salariedId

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

async function addAttendance(workerId, fecha, entrada, salida, minutos, extra = {}) {
  await conn.query(
    `INSERT INTO asistencias (trabajador_id, fecha, hora_entrada, hora_salida, minutos_trabajados, estado, tarifa_hora)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [workerId, fecha, entrada, salida, minutos, salida ? 'Completa' : 'Incompleta', extra.tarifa ?? null]
  )
}

const preview = (id, inicio, descuento) =>
  srv.call('GET', `/payroll/preview?trabajador_id=${id}&periodo_inicio=${inicio}${descuento !== undefined ? `&descuento=${descuento}` : ''}`, { token: token() })

const confirm = (id, inicio, body) =>
  srv.call('POST', '/payroll/confirm', { token: token(), body: { trabajador_id: id, periodo_inicio: inicio, ...body } })

describe('Configuración del trabajador', () => {
  test('alta por horas con frecuencia semanal y tarifas por grupos de días', async () => {
    const res = await srv.call('POST', '/employees', {
      token: token(),
      body: {
        dni: '80000001', nombres: 'Hora', apellidos: 'Semanal', cargo: 'Limpieza', fecha_ingreso: '2026-01-01',
        tipo_pago: 'POR_HORAS', frecuencia_pago: 'SEMANAL', grupos_tarifa: GROUPS
      }
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    hourlyId = res.body.data.id
    assert.equal(res.body.data.payFrequency, 'SEMANAL')
    const groups = res.body.data.rateSchedule.grupos
    assert.equal(groups.length, 3)
    assert.deepEqual(res.body.data.rateSchedule.diasSinTarifa, [])
  })

  test('un sueldo fijo no puede tener pago semanal', async () => {
    const res = await srv.call('POST', '/employees', {
      token: token(),
      body: { dni: '80000009', nombres: 'X', apellidos: 'Y', cargo: 'Z', tipo_pago: 'SUELDO_FIJO', sueldo_inicial: 1500, frecuencia_pago: 'SEMANAL' }
    })
    assert.equal(res.status, 400)
    assert.equal(res.body.code, 'FIXED_SALARY_MONTHLY_ONLY')
  })

  test('alta con sueldo fijo mensual', async () => {
    const res = await srv.call('POST', '/employees', {
      token: token(),
      body: { dni: '80000002', nombres: 'Sueldo', apellidos: 'Mensual', cargo: 'Recepción', fecha_ingreso: '2026-01-01', tipo_pago: 'SUELDO_FIJO', sueldo_inicial: 1800 }
    })
    assert.equal(res.status, 201, JSON.stringify(res.body))
    salariedId = res.body.data.id
    assert.equal(res.body.data.payFrequency, 'MENSUAL')
  })

  test('las tarifas deben cubrir cada día exactamente una vez', async () => {
    const missing = await srv.call('PUT', `/employees/${hourlyId}/rate-schedule`, {
      token: token(), body: { fecha_inicio: '2026-06-01', grupos: [{ dias: ['LUN'], tarifa: 6 }] }
    })
    assert.equal(missing.status, 400)
    assert.equal(missing.body.code, 'DAYS_WITHOUT_RATE')
    const twice = await srv.call('PUT', `/employees/${hourlyId}/rate-schedule`, {
      token: token(), body: { fecha_inicio: '2026-06-01', grupos: [{ dias: ['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB', 'DOM'], tarifa: 6 }, { dias: ['LUN'], tarifa: 8 }] }
    })
    assert.equal(twice.status, 400)
    assert.equal(twice.body.code, 'DAY_IN_TWO_GROUPS')
  })
})

describe('Cálculo semanal por horas', () => {
  test('aplica la tarifa de cada día de la semana y los ajustes existentes', async () => {
    await addAttendance(hourlyId, '2026-03-16', '08:00', '16:00', 480) // lunes 8 h × 6.00 = 48.00
    await addAttendance(hourlyId, '2026-03-17', '08:00', '12:00', 240, { tarifa: 10 }) // martes con tarifa fijada: 4 h × 10 = 40.00
    await addAttendance(hourlyId, '2026-03-21', '09:00', '13:00', 240) // sábado 4 h × 7.50 = 30.00
    await addAttendance(hourlyId, '2026-03-22', '10:00', '12:00', 120) // domingo 2 h × 9.00 = 18.00
    await addAttendance(hourlyId, '2026-03-18', '08:00', null, 0) // sin salida: no se paga
    await conn.query(`INSERT INTO horas_extras (trabajador_id, fecha, minutos, tarifa_aplicada, monto, estado) VALUES (?, '2026-03-19', 60, 9, 9.00, 'APROBADA')`, [hourlyId])
    await conn.query(`INSERT INTO horas_extras (trabajador_id, fecha, minutos, tarifa_aplicada, monto, estado) VALUES (?, '2026-03-20', 60, 9, 9.00, 'PENDIENTE')`, [hourlyId])
    await conn.query(`INSERT INTO catalogo_trabajos_extras (id, nombre, precio_actual) VALUES (1, 'Piscina', 50)`)
    await conn.query(`INSERT INTO registro_trabajos_extras (trabajador_id, trabajo_id, fecha, precio_aplicado, estado) VALUES (?, 1, '2026-03-20', 50.00, 'Registrado')`, [hourlyId])
    await conn.query(`INSERT INTO descuentos (trabajador_id, concepto, monto, monto_amortizado, saldo_pendiente, fecha, estado) VALUES (?, 'Adelanto', 30, 0, 30, '2026-03-10', 'APLICADO')`, [hourlyId])

    const res = await preview(hourlyId, WEEK)
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const d = res.body.data
    assert.equal(d.periodo.inicio, '2026-03-16')
    assert.equal(d.periodo.fin, '2026-03-22')
    assert.equal(d.periodo.frecuencia, 'SEMANAL')
    assert.equal(d.base.importe, 136) // 48 + 40 + 30 + 18
    assert.equal(d.horasExtra.total, 9) // solo la aprobada
    assert.equal(d.trabajosExtra.total, 50)
    assert.equal(d.bruto, 195)
    assert.equal(d.descuentos.totalPendiente, 30)
    assert.equal(d.descuentos.aplicado, 30)
    assert.equal(d.neto, 165)
    assert.equal(d.puedeConfirmar, true)
    assert.ok(d.advertencias.some(a => a.includes('sin hora de salida')))
    assert.ok(d.advertencias.some(a => a.includes('pendientes de aprobación')))
  })

  test('la previsualización no escribe nada en la base', async () => {
    const [[before]] = await conn.query('SELECT COUNT(*) n FROM pagos')
    await preview(hourlyId, WEEK)
    const [[afterCount]] = await conn.query('SELECT COUNT(*) n FROM pagos')
    assert.equal(afterCount.n, before.n)
  })

  test('el descuento no puede superar la deuda ni el bruto', async () => {
    const res = await preview(hourlyId, WEEK, 31)
    assert.equal(res.status, 400)
    assert.equal(res.body.code, 'DISCOUNT_TOO_HIGH')
  })

  test('si el total cambió desde que se mostró, no se paga', async () => {
    const res = await confirm(hourlyId, WEEK, { descuento_aplicado: 30, total_esperado: 170 })
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'TOTAL_CHANGED')
    const [[count]] = await conn.query('SELECT COUNT(*) n FROM pagos WHERE trabajador_id = ?', [hourlyId])
    assert.equal(count.n, 0)
  })
})

describe('Confirmación y doble pago', () => {
  test('dos confirmaciones simultáneas: solo una registra el pago', async () => {
    const body = { descuento_aplicado: 20, total_esperado: 175 }
    const results = await Promise.all([confirm(hourlyId, WEEK, body), confirm(hourlyId, WEEK, body)])
    const statuses = results.map(r => r.status).sort()
    assert.deepEqual(statuses, [200, 409], JSON.stringify(results.map(r => r.body)))
    const [rows] = await conn.query('SELECT total, estado, periodo_inicio, periodo_fin, frecuencia, mes FROM pagos WHERE trabajador_id = ?', [hourlyId])
    assert.equal(rows.length, 1)
    assert.equal(Number(rows[0].total), 175)
    assert.equal(rows[0].estado, 'PAGADO')
    assert.equal(rows[0].frecuencia, 'SEMANAL')
    assert.equal(rows[0].mes, 3)
  })

  test('la confirmación cobra la deuda, marca lo pagado y deja historial', async () => {
    const [[disc]] = await conn.query('SELECT saldo_pendiente, monto_amortizado, estado FROM descuentos WHERE trabajador_id = ?', [hourlyId])
    assert.equal(Number(disc.saldo_pendiente), 10)
    assert.equal(Number(disc.monto_amortizado), 20)
    assert.equal(disc.estado, 'APLICADO')
    const [[amort]] = await conn.query('SELECT SUM(monto) s FROM pago_amortizaciones')
    assert.equal(Number(amort.s), 20)
    const [[ot]] = await conn.query(`SELECT estado FROM horas_extras WHERE trabajador_id = ? AND fecha = '2026-03-19'`, [hourlyId])
    assert.equal(ot.estado, 'PAGADA')
    const [[ew]] = await conn.query('SELECT estado FROM registro_trabajos_extras WHERE trabajador_id = ?', [hourlyId])
    assert.equal(ew.estado, 'Pagado')
    const [[hist]] = await conn.query(`SELECT COUNT(*) n FROM historial_pagos WHERE trabajador_id = ? AND estado_nuevo = 'PAGADO'`, [hourlyId])
    assert.equal(hist.n, 1)
  })

  test('volver a confirmar un período pagado es rechazado', async () => {
    const res = await confirm(hourlyId, WEEK, { descuento_aplicado: 0, total_esperado: 195 })
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'ALREADY_PAID')
  })

  test('ya no se puede marcar PAGADO saltándose la confirmación', async () => {
    const [[p]] = await conn.query('SELECT id FROM pagos WHERE trabajador_id = ?', [hourlyId])
    const res = await srv.call('PATCH', `/payments/${p.id}/status`, { token: token(), body: { estado: 'PAGADO' } })
    assert.equal(res.status, 400)
    assert.equal((await srv.call('POST', '/payments/calculate', { token: token(), body: {} })).status, 404)
  })
})

describe('Recálculo de un período pagado', () => {
  test('no se pueden modificar asistencias ni tarifas de días pagados', async () => {
    const att = await srv.call('POST', '/attendance', {
      token: token(), body: { trabajador_id: hourlyId, fecha: '2026-03-19', hora_entrada: '08:00', hora_salida: '12:00' }
    })
    assert.equal(att.status, 409)
    assert.equal(att.body.code, 'PERIOD_LOCKED')
    const rates = await srv.call('PUT', `/employees/${hourlyId}/rate-schedule`, {
      token: token(), body: { fecha_inicio: '2026-03-20', grupos: [{ dias: ['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB', 'DOM'], tarifa: 20 }] }
    })
    assert.equal(rates.status, 409)
    assert.equal(rates.body.code, 'PERIOD_ALREADY_PAID')
  })

  test('el período pagado conserva sus importes aunque cambien los datos después', async () => {
    // Nuevas tarifas desde la semana siguiente y una alteración directa en la base.
    const rates = await srv.call('PUT', `/employees/${hourlyId}/rate-schedule`, {
      token: token(), body: { fecha_inicio: '2026-03-23', grupos: [{ dias: ['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB', 'DOM'], tarifa: 20 }] }
    })
    assert.equal(rates.status, 200, JSON.stringify(rates.body))
    await conn.query(`UPDATE asistencias SET minutos_trabajados = 600 WHERE trabajador_id = ? AND fecha = '2026-03-16'`, [hourlyId])

    const res = await preview(hourlyId, WEEK)
    assert.equal(res.body.data.estado, 'PAGADO')
    assert.equal(res.body.data.neto, 175)
    assert.equal(res.body.data.base.importe, 136)
    assert.equal(res.body.data.descuentos.aplicado, 20)
    assert.equal(res.body.data.puedeConfirmar, false)
  })

  test('la semana siguiente usa la nueva tarifa', async () => {
    await addAttendance(hourlyId, '2026-03-23', '08:00', '10:00', 120)
    const res = await preview(hourlyId, '2026-03-23', 0)
    assert.equal(res.body.data.base.importe, 40) // 2 h × 20.00
  })
})

describe('Cambio de frecuencia', () => {
  test('no puede empezar dentro de un período pagado', async () => {
    const res = await srv.call('POST', `/employees/${hourlyId}/pay-frequency`, {
      token: token(), body: { frecuencia: 'MENSUAL', fecha_inicio: '2026-03-20' }
    })
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'PERIOD_ALREADY_PAID')
  })

  test('cambiar a mensual a mitad de semana no deja huecos ni superposiciones', async () => {
    const res = await srv.call('POST', `/employees/${hourlyId}/pay-frequency`, {
      token: token(), body: { frecuencia: 'MENSUAL', fecha_inicio: '2026-03-25', motivo: 'Pedido del trabajador' }
    })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(res.body.data.length, 2)

    const list = await srv.call('GET', `/payroll/periods?trabajador_id=${hourlyId}&anio=2026`, { token: token() })
    const periods = list.body.data
    const march = periods.filter(p => p.fin >= '2026-03-16' && p.inicio <= '2026-03-31')
    assert.deepEqual(
      march.map(p => [p.frecuencia, p.inicio, p.fin, p.estado]),
      [
        ['SEMANAL', '2026-03-16', '2026-03-22', 'PAGADO'],
        ['SEMANAL', '2026-03-23', '2026-03-24', 'PENDIENTE'],
        ['MENSUAL', '2026-03-25', '2026-03-31', 'PENDIENTE']
      ]
    )
    for (let i = 1; i < periods.length; i++) {
      const prev = new Date(`${periods[i - 1].fin}T00:00:00Z`)
      prev.setUTCDate(prev.getUTCDate() + 1)
      assert.equal(periods[i].inicio, prev.toISOString().slice(0, 10), `hueco o superposición antes de ${periods[i].inicio}`)
    }
  })

  test('el historial de frecuencias se conserva', async () => {
    const res = await srv.call('GET', `/employees/${hourlyId}/pay-frequency`, { token: token() })
    assert.deepEqual(res.body.data.map(s => [s.frecuencia, s.fecha_inicio, s.fecha_fin]), [
      ['SEMANAL', '2026-01-01', '2026-03-24'],
      ['MENSUAL', '2026-03-25', null]
    ])
  })

  test('un período inexistente se rechaza con un mensaje claro', async () => {
    const res = await preview(hourlyId, '2026-03-18')
    assert.equal(res.status, 400)
    assert.equal(res.body.code, 'INVALID_PERIOD')
  })
})

describe('Superposición con pagos antiguos', () => {
  test('no se puede pagar una semana cuyas fechas ya se pagaron en un mes', async () => {
    // Trabajador con un pago mensual antiguo de abril y luego frecuencia semanal.
    await conn.query(
      `INSERT INTO pagos (trabajador_id, mes, anio, frecuencia, periodo_inicio, periodo_fin, pago_base, total, estado, fecha_pago)
       VALUES (1, 4, 2026, 'MENSUAL', '2026-04-01', '2026-04-30', 100, 100, 'PAGADO', NOW())`
    )
    await conn.query(`INSERT INTO frecuencias_pago (trabajador_id, frecuencia, fecha_inicio) VALUES (1, 'SEMANAL', '2026-01-01')`)
    await conn.query(`INSERT INTO tarifas (trabajador_id, dias_aplicables, tarifa_por_hora, fecha_inicio) VALUES (1, 'Todos', 5, '2026-01-01')`)
    const res = await preview(1, '2026-04-27') // semana 27/04 – 03/05 se cruza con abril pagado
    assert.equal(res.status, 200)
    assert.equal(res.body.data.puedeConfirmar, false)
    assert.ok(res.body.data.errores[0].includes('No se pueden pagar dos veces'))
    const conf = await confirm(1, '2026-04-27', { descuento_aplicado: 0, total_esperado: 0 })
    assert.equal(conf.status, 422)
  })
})

describe('Pagos antiguos más amplios que el período', () => {
  test('un mes pagado completo cuenta como pagado aunque el trabajador ingresó a mitad de mes', async () => {
    // Caso real: ingreso el 12/01 y pago antiguo del 01/01 al 31/01.
    await conn.query(`UPDATE trabajadores SET fecha_ingreso = '2026-01-12' WHERE id = 2`)
    await conn.query(`INSERT INTO frecuencias_pago (trabajador_id, frecuencia, fecha_inicio) VALUES (2, 'MENSUAL', '2026-01-12')`)
    await conn.query(
      `INSERT INTO pagos (trabajador_id, mes, anio, frecuencia, periodo_inicio, periodo_fin, pago_base, total, estado, fecha_pago)
       VALUES (2, 1, 2026, 'MENSUAL', '2026-01-01', '2026-01-31', 833, 833, 'PAGADO', NOW())`
    )
    const list = await srv.call('GET', '/payroll/periods?trabajador_id=2&anio=2026', { token: token() })
    const jan = list.body.data[0]
    assert.deepEqual([jan.inicio, jan.fin, jan.estado, jan.total], ['2026-01-12', '2026-01-31', 'PAGADO', 833])
    const res = await preview(2, '2026-01-12')
    assert.equal(res.body.data.estado, 'PAGADO')
    assert.equal(res.body.data.neto, 833)
  })
})

describe('Sueldo fijo mensual', () => {
  test('usa el sueldo vigente del mes', async () => {
    const res = await preview(salariedId, '2026-03-01')
    assert.equal(res.status, 200, JSON.stringify(res.body))
    assert.equal(res.body.data.base.importe, 1800)
    assert.equal(res.body.data.periodo.fin, '2026-03-31')
  })

  test('sin sueldo registrado muestra un error en lugar de inventar un monto', async () => {
    await conn.query('DELETE FROM historial_sueldos WHERE trabajador_id = ?', [salariedId])
    const res = await preview(salariedId, '2026-03-01')
    assert.equal(res.body.data.base.importe, 0)
    assert.equal(res.body.data.puedeConfirmar, false)
    assert.ok(res.body.data.errores[0].includes('No hay un sueldo registrado'))
  })
})

describe('Anulación de un pago confirmado', () => {
  const annul = (id, motivo) => srv.call('POST', `/payroll/payments/${id}/annul`, { token: token(), body: { motivo } })
  let paid

  test('exige motivo', async () => {
    ;[paid] = (await conn.query(`SELECT * FROM pagos WHERE trabajador_id = ? AND periodo_inicio = ? AND estado = 'PAGADO'`, [hourlyId, WEEK]))[0]
    assert.ok(paid, 'debe existir el pago de la semana de prueba')
    const res = await annul(paid.id, 'x')
    assert.equal(res.status, 400)
    assert.equal(res.body.code, 'REASON_REQUIRED')
  })

  test('anula: devuelve la deuda cobrada y deja lo del período por pagar', async () => {
    const [[before]] = await conn.query('SELECT saldo_pendiente FROM descuentos WHERE trabajador_id = ?', [hourlyId])
    const res = await annul(paid.id, 'Se pagó con un monto equivocado')
    assert.equal(res.status, 200, JSON.stringify(res.body))

    const [[p]] = await conn.query('SELECT estado, anulado, anulado_por_nombre, motivo_anulacion FROM pagos WHERE id = ?', [paid.id])
    assert.equal(p.estado, 'ANULADO')
    assert.equal(p.anulado, 1)
    assert.ok(p.anulado_por_nombre)
    assert.equal(p.motivo_anulacion, 'Se pagó con un monto equivocado')

    const [[disc]] = await conn.query('SELECT saldo_pendiente, monto_amortizado FROM descuentos WHERE trabajador_id = ?', [hourlyId])
    assert.equal(Number(disc.saldo_pendiente), Number(before.saldo_pendiente) + Number(paid.descuentos))
    const [[ot]] = await conn.query(`SELECT estado FROM horas_extras WHERE trabajador_id = ? AND fecha = '2026-03-19'`, [hourlyId])
    assert.equal(ot.estado, 'APROBADA')
    const [[ew]] = await conn.query('SELECT estado FROM registro_trabajos_extras WHERE trabajador_id = ?', [hourlyId])
    assert.equal(ew.estado, 'Registrado')
  })

  test('no se puede anular dos veces ni reactivar', async () => {
    const again = await annul(paid.id, 'Otra vez')
    assert.equal(again.status, 409)
    assert.equal(again.body.code, 'ALREADY_ANNULLED')
    const reactivate = await srv.call('PATCH', `/payments/${paid.id}/status`, { token: token(), body: { estado: 'CALCULADO' } })
    assert.equal(reactivate.status, 409)
    assert.equal(reactivate.body.code, 'ALREADY_ANNULLED')
  })

  test('el período se vuelve a pagar como un pago nuevo y el anulado se conserva', async () => {
    const pre = await preview(hourlyId, WEEK, 0)
    assert.equal(pre.body.data.estado, 'PENDIENTE')
    const res = await confirm(hourlyId, WEEK, { descuento_aplicado: 0, total_esperado: pre.body.data.neto })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    const [rows] = await conn.query('SELECT id, estado, anulado FROM pagos WHERE trabajador_id = ? AND periodo_inicio = ? ORDER BY id', [hourlyId, WEEK])
    assert.deepEqual(rows.map(r => [r.estado, r.anulado]), [['ANULADO', 1], ['PAGADO', 0]])
    const list = await srv.call('GET', `/payroll/payments?trabajador_id=${hourlyId}`, { token: token() })
    const week = list.body.data.filter(x => x.periodoInicio === WEEK)
    assert.deepEqual(week.map(x => x.anulado), [false, true])
    assert.equal(week[1].motivoAnulacion, 'Se pagó con un monto equivocado')
  })

  test('no se anula un pago si la gratificación del semestre ya se pagó', async () => {
    const [[p]] = await conn.query(`SELECT id, anio FROM pagos WHERE trabajador_id = ? AND periodo_inicio = ? AND estado = 'PAGADO'`, [hourlyId, WEEK])
    await conn.query(`INSERT INTO gratificaciones (trabajador_id, anio, periodo, total, estado) VALUES (?, ?, 'JULIO', 100, 'PAGADO')`, [hourlyId, p.anio])
    const res = await annul(p.id, 'Intento de anular')
    assert.equal(res.status, 409)
    assert.equal(res.body.code, 'GRATIFICATION_PAID')
    await conn.query('DELETE FROM gratificaciones WHERE trabajador_id = ?', [hourlyId])
  })
})
