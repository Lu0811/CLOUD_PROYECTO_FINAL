import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { compareDay, scheduleOn, summarize } from '../src/services/timeBalance.js'

const day = { entrada: '08:00', salida: '16:00', minutos: 480 }
const night = { entrada: '19:00', salida: '07:00', minutos: 720 }
const shift = (entry, exitTime, minutos) => ({ entry, exitTime, minutos })

describe('Saldo de tiempo (sueldo fijo, solo informativo)', () => {
  test('cumplió el horario (dentro de la tolerancia): no se marca nada', () => {
    assert.equal(compareDay(day, [shift('08:04', '15:57', 473)]), null)
  })

  test('llegó tarde: debe los minutos de tardanza', () => {
    const r = compareDay(day, [shift('08:25', '16:00', 455)])
    assert.equal(r.minutos, -25)
    assert.equal(r.tipo, 'DEBE')
    assert.match(r.detalle, /llegó 08:25/)
  })

  test('se quedó más: tiempo a favor', () => {
    const r = compareDay(day, [shift('08:00', '17:10', 550)])
    assert.equal(r.minutos, 70)
    assert.equal(r.tipo, 'EXTRA')
  })

  test('el tiempo de más de otro día descuenta lo que debía', () => {
    const s = summarize([compareDay(day, [shift('08:40', '16:00', 440)]), compareDay(day, [shift('08:00', '16:45', 525)])])
    assert.equal(s.saldo, 5)
    assert.equal(s.tardanzas.minutos, 40)
    assert.equal(s.extra.minutos, 45)
  })

  test('falta un día con horario: debe la jornada completa', () => {
    const r = compareDay(day, [])
    assert.equal(r.tipo, 'FALTA')
    assert.equal(r.minutos, -480)
  })

  test('turno de noche que pasa la medianoche', () => {
    assert.equal(compareDay(night, [shift('19:02', '07:01', 719)]), null)
    assert.equal(compareDay(night, [shift('19:30', '07:00', 690)]).minutos, -30)
    assert.equal(compareDay(night, [shift('18:50', '07:20', 750)]).minutos, 30)
  })

  test('sin hora de salida no se compara; día de descanso trabajado suma a favor', () => {
    assert.equal(compareDay(day, [shift('08:00', null, 0)]).tipo, 'SIN_SALIDA')
    assert.equal(compareDay(null, [shift('09:00', '13:00', 240)]).minutos, 240)
    assert.equal(compareDay(null, []), null)
  })

  test('el horario aplica según el día de la semana y su vigencia', () => {
    const rows = [{ dia: 'LUNES', entrada: '08:00', salida: '16:00', desde: '2026-01-01', hasta: null }]
    assert.ok(scheduleOn(rows, '2026-11-16')) // lunes
    assert.equal(scheduleOn(rows, '2026-11-17'), null) // martes: descanso
    assert.equal(scheduleOn(rows, '2025-12-29'), null) // antes de la vigencia
  })
})
