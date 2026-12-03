import { query } from '../config/db.js'
import { httpError } from '../utils/httpError.js'

// Consulta de DNI (RENIEC) a través de apiperu.dev. El token vive solo en
// backend/.env (APIPERU_TOKEN): nunca se envía al navegador.
const APIPERU_URL = 'https://apiperu.dev/api/dni'
const TIMEOUT_MS = 8000

// Partículas de apellidos que se escriben en minúscula: "DE LA CRUZ" -> "de la Cruz".
const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'di', 'van', 'von'])

/** RENIEC devuelve todo en mayúsculas; el sistema guarda los nombres en formato título. */
export function toTitleCase(text) {
  return String(text || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((word, i) => (i > 0 && PARTICLES.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ')
}

async function findRegisteredWorker(dni) {
  const rows = await query(
    'SELECT id, nombres, apellidos, estado FROM trabajadores WHERE dni = ? LIMIT 1',
    [dni]
  )
  if (!rows.length) return null
  const w = rows[0]
  return { id: String(w.id), nombre: `${w.nombres} ${w.apellidos}`.trim(), estado: w.estado }
}

async function fetchFromApiPeru(dni, token) {
  let res
  try {
    res = await fetch(APIPERU_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dni }),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch {
    throw httpError(503, 'No se pudo conectar con el servicio de consulta de DNI. Revisa la conexión a internet o completa los datos a mano.', 'DNI_SERVICE_UNAVAILABLE')
  }

  const body = await res.json().catch(() => ({}))
  if (res.status === 401 || res.status === 403) {
    console.error('[DNI] apiperu.dev rechazó el token (APIPERU_TOKEN en backend/.env)')
    throw httpError(502, 'El servicio de consulta de DNI rechazó el token configurado. Completa los datos a mano.', 'DNI_TOKEN_INVALID')
  }
  if (res.status === 429) {
    throw httpError(429, 'Se alcanzó el límite de consultas de DNI del plan gratuito. Completa los datos a mano.', 'DNI_QUOTA_EXCEEDED')
  }
  const data = body?.data
  if (!res.ok || !body?.success || !data || !(data.nombres || data.apellido_paterno)) {
    if (res.status >= 500) {
      throw httpError(503, 'El servicio de consulta de DNI no responde. Completa los datos a mano.', 'DNI_SERVICE_UNAVAILABLE')
    }
    throw httpError(404, 'No se encontraron datos para ese DNI. Verifica el número o completa los datos a mano.', 'DNI_NOT_FOUND')
  }

  return {
    nombres: toTitleCase(data.nombres),
    apellidos: toTitleCase([data.apellido_paterno, data.apellido_materno].filter(Boolean).join(' ')),
    direccion: String(data.direccion_completa || data.direccion || '').trim()
  }
}

/**
 * Busca un DNI: primero en los trabajadores ya registrados (sin internet ni
 * consumir consultas) y, si no está, en RENIEC vía apiperu.dev.
 */
export async function lookupDni(rawDni) {
  const dni = String(rawDni || '').trim()
  if (!/^\d{8}$/.test(dni)) throw httpError(400, 'El DNI debe tener 8 dígitos', 'INVALID_DNI')

  const registered = await findRegisteredWorker(dni)
  if (registered) {
    return { dni, encontrado: false, yaRegistrado: registered, nombres: '', apellidos: '', direccion: '' }
  }

  const token = (process.env.APIPERU_TOKEN || '').trim()
  if (!token) {
    throw httpError(503, 'La consulta de DNI no está configurada (falta APIPERU_TOKEN en backend/.env). Completa los datos a mano.', 'DNI_LOOKUP_DISABLED')
  }

  const person = await fetchFromApiPeru(dni, token)
  return { dni, encontrado: true, yaRegistrado: null, ...person }
}
