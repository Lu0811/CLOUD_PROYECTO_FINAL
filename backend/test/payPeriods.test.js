import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPeriods, parseDias, weekdayCode, startOfWeek, endOfMonth, describeDias, isIsoDate, addDays
} from '../src/utils/payPeriods.js'

const EMPLOYMENT = { ingreso: '2026-01-01', salida: null }

/** Comprueba que los períodos cubren cada día de [desde, hasta] exactamente una vez. */
function assertExactCoverage(periods, desde, hasta) {
  const seen = new Map()
  for (const p of periods) {
    for (let d = p.inicio; d <= p.fin; d = addDays(d, 1)) {
      if (d < desde || d > hasta) continue
      seen.set(d, (seen.get(d) || 0) + 1)
    }
  }
  for (let d = desde; d <= hasta; d = addDays(d, 1)) {
    assert.equal(seen.get(d), 1, `el día ${d} aparece ${seen.get(d) || 0} veces`)
  }
}

describe('Fechas', () => {
  test('la semana empieza el lunes', () => {
    assert.equal(weekdayCode('2026-03-16'), 'LUN')
    assert.equal(weekdayCode('2026-03-22'), 'DOM')
    assert.equal(startOfWeek('2026-03-22'), '2026-03-16')
    assert.equal(startOfWeek('2026-03-16'), '2026-03-16')
  })

  test('fin de mes, incluido febrero bisiesto', () => {
    assert.equal(endOfMonth('2026-02-10'), '2026-02-28')
    assert.equal(endOfMonth('2028-02-10'), '2028-02-29')
    assert.equal(endOfMonth('2026-12-31'), '2026-12-31')
  })

  test('valida fechas ISO reales', () => {
    assert.equal(isIsoDate('2026-02-28'), true)
    assert.equal(isIsoDate('2026-02-30'), false)
    assert.equal(isIsoDate('30/02/2026'), false)
  })
})

describe('Períodos', () => {
  test('mensual: un período por mes, del 1 al último día', () => {
    const periods = buildPeriods([{ frecuencia: 'MENSUAL', fecha_inicio: '2026-01-01', fecha_fin: null }], EMPLOYMENT, '2026-01-01', '2026-12-31')
    assert.equal(periods.length, 12)
    assert.equal(periods[1].inicio, '2026-02-01')
    assert.equal(periods[1].fin, '2026-02-28')
    assertExactCoverage(periods, '2026-01-01', '2026-12-31')
  })

  test('semanal: lunes a domingo y la semana que cruza meses va completa al mes en que termina', () => {
    const periods = buildPeriods([{ frecuencia: 'SEMANAL', fecha_inicio: '2026-01-05', fecha_fin: null }], EMPLOYMENT, '2026-11-01', '2026-12-31')
    const cross = periods.find(p => p.inicio === '2026-11-30')
    assert.ok(cross, 'existe la semana del 30/11')
    assert.equal(cross.fin, '2026-12-06')
    assert.equal(cross.parcial, false)
    assert.equal(cross.mes, 12)
    for (const p of periods) {
      assert.equal(weekdayCode(p.inicio), 'LUN')
      assert.equal(weekdayCode(p.fin), 'DOM')
    }
  })

  test('cambio de mensual a semanal a mitad de semana: sin huecos ni superposición', () => {
    const segments = [
      { frecuencia: 'MENSUAL', fecha_inicio: '2026-01-01', fecha_fin: '2026-03-17' },
      { frecuencia: 'SEMANAL', fecha_inicio: '2026-03-18', fecha_fin: null } // miércoles
    ]
    const periods = buildPeriods(segments, EMPLOYMENT, '2026-01-01', '2026-04-30')
    assertExactCoverage(periods, '2026-01-01', '2026-04-30')
    const lastMonthly = periods.filter(p => p.frecuencia === 'MENSUAL').at(-1)
    assert.deepEqual([lastMonthly.inicio, lastMonthly.fin, lastMonthly.parcial], ['2026-03-01', '2026-03-17', true])
    const firstWeekly = periods.find(p => p.frecuencia === 'SEMANAL')
    assert.deepEqual([firstWeekly.inicio, firstWeekly.fin, firstWeekly.parcial], ['2026-03-18', '2026-03-22', true])
  })

  test('cambio de semanal a mensual: sin huecos ni superposición', () => {
    const segments = [
      { frecuencia: 'SEMANAL', fecha_inicio: '2026-01-01', fecha_fin: '2026-06-30' },
      { frecuencia: 'MENSUAL', fecha_inicio: '2026-07-01', fecha_fin: null }
    ]
    const periods = buildPeriods(segments, EMPLOYMENT, '2026-06-01', '2026-08-31')
    assertExactCoverage(periods, '2026-06-01', '2026-08-31')
  })

  test('respeta ingreso y cese del trabajador', () => {
    const periods = buildPeriods(
      [{ frecuencia: 'SEMANAL', fecha_inicio: '2026-01-01', fecha_fin: null }],
      { ingreso: '2026-03-04', salida: '2026-03-20' },
      '2026-01-01', '2026-12-31'
    )
    assert.equal(periods[0].inicio, '2026-03-04')
    assert.equal(periods.at(-1).fin, '2026-03-20')
    assertExactCoverage(periods, '2026-03-04', '2026-03-20')
  })
})

describe('Días de una tarifa', () => {
  test('interpreta el formato nuevo y los textos antiguos', () => {
    assert.deepEqual(parseDias('LUN,MAR,MIE'), ['LUN', 'MAR', 'MIE'])
    assert.deepEqual(parseDias('Lunes - Viernes'), ['LUN', 'MAR', 'MIE', 'JUE', 'VIE'])
    assert.deepEqual(parseDias('Lunes - Sábado'), ['LUN', 'MAR', 'MIE', 'JUE', 'VIE', 'SAB'])
    assert.deepEqual(parseDias('Lunes - Domingo').length, 7)
    assert.deepEqual(parseDias('Sábado'), ['SAB'])
    assert.deepEqual(parseDias('Todos').length, 7)
    assert.deepEqual(parseDias('sábado y domingo'), ['SAB', 'DOM'])
    assert.deepEqual(parseDias('cualquier cosa'), [])
  })

  test('describe grupos de días de forma legible', () => {
    assert.equal(describeDias(['LUN', 'MAR', 'MIE', 'JUE', 'VIE']), 'Lunes a Viernes')
    assert.equal(describeDias(['SAB', 'DOM']), 'Sábado, Domingo')
    assert.equal(describeDias(['LUN', 'MIE']), 'Lunes, Miércoles')
  })
})
