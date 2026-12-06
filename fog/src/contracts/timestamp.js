import { EventValidationError } from './event.js'

/** Strict device wall time, no implicit host timezone or Date.parse normalization. */
export function normalizeTimestamp(value, timezone) {
  if (typeof value !== 'string') throw new EventValidationError('Device timestamp must be a string')
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(String(value))
  if (!match || !['America/Lima', 'UTC'].includes(timezone)) {
    throw new EventValidationError('Expected device wall time YYYY-MM-DD HH:mm:ss in America/Lima or UTC')
  }
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number)
  // The simulated contract deliberately covers modern Peruvian wall times only.
  if (year < 2000 || year > 2099) throw new EventValidationError('Simulation dates must be between 2000 and 2099')
  const wall = Date.UTC(year, month - 1, day, hour, minute, second)
  const normalized = new Date(wall).toISOString().slice(0, 19).replace('T', ' ')
  if (normalized !== value.replace('T', ' ')) throw new EventValidationError('Invalid device date or time')
  const instant = wall + (timezone === 'America/Lima' ? 5 * 60 * 60 * 1000 : 0)
  // Verify the assumed modern offset using the runtime timezone database.
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(instant)
  const fields = Object.fromEntries(parts.map(part => [part.type, part.value]))
  if (`${fields.year}-${fields.month}-${fields.day} ${fields.hour}:${fields.minute}:${fields.second}` !== normalized) {
    throw new EventValidationError('Unsupported timezone offset for this device timestamp')
  }
  return new Date(instant).toISOString()
}

export function shiftWallTime(value, minutes) {
  normalizeTimestamp(value, 'UTC')
  const time = Date.parse(value.replace(' ', 'T') + '.000Z') + minutes * 60000
  const shifted = new Date(time).toISOString().slice(0, 19).replace('T', ' ')
  normalizeTimestamp(shifted, 'UTC')
  return shifted
}
