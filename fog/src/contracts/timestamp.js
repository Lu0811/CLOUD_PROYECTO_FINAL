import { EventValidationError } from './event.js'

function validateTimezone(timezone) {
  try { new Intl.DateTimeFormat('en', { timeZone: timezone }); return timezone }
  catch { throw new EventValidationError(`Unsupported timezone: ${timezone}`) }
}

function wallToUtc(wallMs, timezone) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(wallMs)
  const f = Object.fromEntries(parts.map(p => [p.type, p.value]))
  return `${f.year}-${f.month}-${f.day} ${f.hour}:${f.minute}:${f.second}`
}

/** Strict device wall time, no implicit host timezone or Date.parse normalization. */
export function normalizeTimestamp(value, timezone) {
  if (typeof value !== 'string') throw new EventValidationError('Device timestamp must be a string')
  const match = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(String(value))
  if (!match) throw new EventValidationError('Expected device wall time YYYY-MM-DD HH:mm:ss')
  validateTimezone(timezone)
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number)
  if (year < 2000 || year > 2099) throw new EventValidationError('Dates must be between 2000 and 2099')
  const wall = Date.UTC(year, month - 1, day, hour, minute, second)
  const normalized = new Date(wall).toISOString().slice(0, 19).replace('T', ' ')
  if (normalized !== value.replace('T', ' ')) throw new EventValidationError('Invalid device date or time')
  if (timezone === 'UTC') return new Date(wall).toISOString()
  // Binary-search the UTC instant whose wall time in this timezone matches the input.
  // Start with the known fixed offsets, then verify with the runtime timezone database.
  const KNOWN_OFFSETS = { 'America/Lima': 5, 'America/Sao_Paulo': 3 }
  const guessHours = KNOWN_OFFSETS[timezone] ?? 0
  let instant = wall + guessHours * 3600_000
  // Verify and correct: the guess may be wrong during DST transitions.
  for (let attempt = 0; attempt < 3; attempt++) {
    const rendered = wallToUtc(instant, timezone)
    if (rendered === normalized) return new Date(instant).toISOString()
    // Compute the drift and adjust.
    const renderedMs = Date.UTC(...rendered.split(/[- :]/).map((v, i) => i === 1 ? +v - 1 : +v))
    instant += wall - renderedMs
  }
  throw new EventValidationError('Unsupported timezone offset for this device timestamp')
}

export function shiftWallTime(value, minutes) {
  normalizeTimestamp(value, 'UTC')
  const time = Date.parse(value.replace(' ', 'T') + '.000Z') + minutes * 60000
  const shifted = new Date(time).toISOString().slice(0, 19).replace('T', ' ')
  normalizeTimestamp(shifted, 'UTC')
  return shifted
}
