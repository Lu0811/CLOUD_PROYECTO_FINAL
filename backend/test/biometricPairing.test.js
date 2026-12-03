import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { pairPunches, localToMinutes } from '../src/services/biometricPairing.js'

const p = (fechaHora, id = fechaHora) => ({ id, fechaHora })
const summary = ({ shifts, duplicates }) => ({
  shifts: shifts.map(s => [s.entrada.fechaHora, s.salida?.fechaHora ?? null, s.abierta]),
  duplicates: duplicates.map(d => d.fechaHora)
})
const NOW = '2026-12-10 12:00:00'

describe('Emparejar marcaciones del reloj', () => {
  test('turno de día normal', () => {
    const r = pairPunches([p('2026-12-01 08:00:00'), p('2026-12-01 17:00:00')], { now: NOW })
    assert.deepEqual(summary(r).shifts, [['2026-12-01 08:00:00', '2026-12-01 17:00:00', false]])
  })

  test('turno que pasa la medianoche queda en la fecha de entrada', () => {
    const r = pairPunches([p('2026-12-01 18:00:00'), p('2026-12-02 02:00:00')], { now: NOW })
    assert.deepEqual(summary(r).shifts, [['2026-12-01 18:00:00', '2026-12-02 02:00:00', false]])
  })

  test('varios días seguidos, incluido un turno nocturno', () => {
    const r = pairPunches([
      p('2026-12-01 08:00:00'), p('2026-12-01 16:00:00'),
      p('2026-12-02 22:00:00'), p('2026-12-03 06:00:00'),
      p('2026-12-03 22:00:00'), p('2026-12-04 06:30:00')
    ], { now: NOW })
    assert.deepEqual(summary(r).shifts, [
      ['2026-12-01 08:00:00', '2026-12-01 16:00:00', false],
      ['2026-12-02 22:00:00', '2026-12-03 06:00:00', false],
      ['2026-12-03 22:00:00', '2026-12-04 06:30:00', false]
    ])
  })

  test('marcar dos veces seguidas cuenta como una sola marcación', () => {
    const r = pairPunches([
      p('2026-12-01 08:00:00'), p('2026-12-01 08:01:30'),
      p('2026-12-01 17:00:00'), p('2026-12-01 17:02:00')
    ], { now: NOW })
    assert.deepEqual(summary(r), {
      shifts: [['2026-12-01 08:00:00', '2026-12-01 17:00:00', false]],
      duplicates: ['2026-12-01 08:01:30', '2026-12-01 17:02:00']
    })
  })

  test('una repetición de la salida ya procesada no abre un turno nuevo', () => {
    const r = pairPunches([p('2026-12-01 17:01:00')], { now: NOW, previous: { fechaHora: '2026-12-01 17:00:00' } })
    assert.deepEqual(summary(r), { shifts: [], duplicates: ['2026-12-01 17:01:00'] })
  })

  test('olvidó marcar la salida: ese turno queda incompleto y el día siguiente se arma bien', () => {
    const r = pairPunches([
      p('2026-12-01 08:00:00'),
      p('2026-12-02 08:00:00'), p('2026-12-02 17:00:00')
    ], { now: NOW })
    assert.deepEqual(summary(r).shifts, [
      ['2026-12-01 08:00:00', null, false],
      ['2026-12-02 08:00:00', '2026-12-02 17:00:00', false]
    ])
  })

  test('la última entrada sin salida queda abierta si es reciente', () => {
    const r = pairPunches([p('2026-12-10 06:00:00')], { now: NOW })
    assert.deepEqual(summary(r).shifts, [['2026-12-10 06:00:00', null, true]])
  })

  test('una entrada antigua sin salida ya no queda abierta', () => {
    const r = pairPunches([p('2026-12-08 06:00:00')], { now: NOW })
    assert.deepEqual(summary(r).shifts, [['2026-12-08 06:00:00', null, false]])
  })

  test('respeta el máximo de horas por turno configurado', () => {
    const punches = [p('2026-12-01 06:00:00'), p('2026-12-01 20:00:00')] // 14 h
    assert.equal(pairPunches(punches, { now: NOW, maxShiftHours: 16 }).shifts.length, 1)
    assert.deepEqual(summary(pairPunches(punches, { now: NOW, maxShiftHours: 12 })).shifts, [
      ['2026-12-01 06:00:00', null, false],
      ['2026-12-01 20:00:00', null, false]
    ])
  })

  test('ordena las marcaciones aunque lleguen desordenadas', () => {
    const r = pairPunches([p('2026-12-01 17:00:00'), p('2026-12-01 08:00:00')], { now: NOW })
    assert.deepEqual(summary(r).shifts, [['2026-12-01 08:00:00', '2026-12-01 17:00:00', false]])
  })

  test('calcula minutos sin depender de la zona horaria', () => {
    assert.equal(localToMinutes('2026-12-02 02:00:00') - localToMinutes('2026-12-01 18:00:00'), 480)
    assert.throws(() => localToMinutes('no-es-fecha'))
  })
})
