/**
 * Arma turnos (entrada/salida) a partir de las marcaciones del reloj biométrico.
 *
 * El reloj no distingue entrada de salida, así que se emparejan en orden: una
 * marcación abre el turno y la siguiente lo cierra, aunque sea al día siguiente
 * (turnos que pasan la medianoche). Reglas:
 *  - Marcaciones a menos de `dedupMinutes` de la anterior son repeticiones.
 *  - Si la siguiente marcación llega después de `maxShiftHours`, el turno
 *    anterior queda sin salida (incompleto) y la nueva abre otro turno.
 *  - Un turno sin salida cuya entrada es reciente queda "abierto": la salida
 *    puede llegar en la próxima sincronización.
 *
 * Las fechas se manejan como texto local 'YYYY-MM-DD HH:MM:SS' (hora del reloj).
 */

export const DEFAULT_PAIRING_OPTIONS = { dedupMinutes: 3, maxShiftHours: 16 }

/** Minutos absolutos de una fecha local 'YYYY-MM-DD HH:MM:SS' (sin zona horaria). */
export function localToMinutes(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(value))
  if (!m) throw new Error(`Fecha de marcación inválida: ${value}`)
  const [, y, mo, d, h, mi, s = '0'] = m
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) / 60000
}

/**
 * @param {Array<{fechaHora: string}>} punches  Marcaciones pendientes de un trabajador.
 * @param {object} [opts]
 * @param {{fechaHora: string}|null} [opts.previous]  Última marcación ya procesada
 *   (para detectar repeticiones de una salida que ya cerró un turno).
 * @param {string} opts.now  Hora local actual 'YYYY-MM-DD HH:MM:SS'.
 * @returns {{ shifts: Array<{entrada, salida, abierta: boolean}>, duplicates: Array }}
 */
export function pairPunches(punches, { previous = null, now, dedupMinutes, maxShiftHours } = {}) {
  const dedup = dedupMinutes ?? DEFAULT_PAIRING_OPTIONS.dedupMinutes
  const maxShift = (maxShiftHours ?? DEFAULT_PAIRING_OPTIONS.maxShiftHours) * 60
  const nowMin = localToMinutes(now)

  const sorted = [...punches].sort((a, b) => localToMinutes(a.fechaHora) - localToMinutes(b.fechaHora))

  const kept = []
  const duplicates = []
  let last = previous ? localToMinutes(previous.fechaHora) : null
  for (const p of sorted) {
    const t = localToMinutes(p.fechaHora)
    if (last !== null && t - last < dedup) {
      duplicates.push(p)
      continue
    }
    kept.push(p)
    last = t
  }

  const shifts = []
  for (let i = 0; i < kept.length; ) {
    const entrada = kept[i]
    const siguiente = kept[i + 1]
    const start = localToMinutes(entrada.fechaHora)
    if (siguiente && localToMinutes(siguiente.fechaHora) - start <= maxShift) {
      shifts.push({ entrada, salida: siguiente, abierta: false })
      i += 2
    } else {
      shifts.push({ entrada, salida: null, abierta: !siguiente && nowMin - start <= maxShift })
      i += 1
    }
  }

  return { shifts, duplicates }
}
