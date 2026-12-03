/** Clave para comparar nombres de conceptos: sin tildes, sin mayúsculas y sin espacios de más. */
export function conceptKey(nombre) {
  return String(nombre ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Nombre limpio para guardar: sin espacios de más. */
export function cleanConceptName(nombre) {
  return String(nombre ?? '').replace(/\s+/g, ' ').trim()
}
