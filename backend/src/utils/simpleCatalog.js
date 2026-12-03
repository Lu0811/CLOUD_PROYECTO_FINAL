import { query } from '../config/db.js'
import { httpError } from './httpError.js'
import { cleanConceptName, conceptKey } from './conceptKey.js'

/**
 * Catálogo simple de nombres (conceptos de descuento, cargos...): se elige de la
 * lista o se escribe uno nuevo, sin repetir uno existente. "Adelanto", "ADELANTO"
 * y "Adelanto " son el mismo.
 * @param table tabla con columnas id, nombre, estado
 * @param label nombre de la cosa para los mensajes ("concepto", "cargo")
 */
export function simpleCatalog(table, label) {
  return {
    async list() {
      return query(`SELECT id, nombre FROM ${table} WHERE estado = 'Activo' ORDER BY nombre ASC`)
    },

    async create({ nombre } = {}) {
      const clean = cleanConceptName(nombre)
      if (clean.length < 2) throw httpError(400, `Escribe el ${label} (mínimo 2 letras)`, 'CATALOG_NAME_REQUIRED')
      if (clean.length > 100) throw httpError(400, `El ${label} es muy largo (máximo 100 caracteres)`, 'CATALOG_NAME_TOO_LONG')
      const key = conceptKey(clean)
      const existing = (await query(`SELECT id, nombre, estado FROM ${table}`)).find(c => conceptKey(c.nombre) === key)
      if (existing) {
        if (existing.estado === 'Activo') {
          throw httpError(409, `El ${label} "${existing.nombre}" ya existe: elígelo de la lista.`, 'CATALOG_DUPLICATE', { id: existing.id, nombre: existing.nombre })
        }
        await query(`UPDATE ${table} SET estado = 'Activo' WHERE id = ?`, [existing.id])
        return { id: existing.id, nombre: existing.nombre }
      }
      const result = await query(`INSERT INTO ${table} (nombre) VALUES (?)`, [clean])
      return { id: result.insertId, nombre: clean }
    },

    /** Si se usó un nombre nuevo (p. ej. al guardar), queda en el catálogo para la próxima vez. */
    async remember(nombre, q = query) {
      const clean = cleanConceptName(nombre).slice(0, 100)
      if (clean.length >= 2) await q(`INSERT IGNORE INTO ${table} (nombre) VALUES (?)`, [clean])
    }
  }
}
