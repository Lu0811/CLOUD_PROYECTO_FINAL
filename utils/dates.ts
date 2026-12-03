/**
 * Fecha de hoy en la hora de esta PC, "YYYY-MM-DD".
 * No usar new Date().toISOString(): está en UTC y en Perú desde las 7 p. m. ya da el día siguiente.
 */
export function todayIso(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
