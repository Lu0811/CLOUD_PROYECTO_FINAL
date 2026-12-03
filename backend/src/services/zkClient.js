// Cliente del reloj ZKTeco (protocolo TCP, puerto 4370).
//
// Usa zkteco-js para el protocolo, pero SOLO expone lectura y el ajuste de hora.
// La librería también trae funciones que borran datos del reloj (clearData,
// clearAttendanceLog, deleteUser): este sistema nunca las usa.
//
// zkteco-js no implementa la clave de comunicación (Comm Key), así que aquí se
// añade el paso CMD_AUTH después de conectar.
import Zkteco from 'zkteco-js'

const CMD_CONNECT = 1000
const CMD_AUTH = 1102
const CMD_ACK_OK = 2000
const CMD_ACK_UNAUTH = 2005

/** Algoritmo de la clave de comunicación del protocolo ZK (igual que pyzk make_commkey). */
export function makeCommKey(key, sessionId, ticks = 50) {
  let k = 0
  for (let i = 0; i < 32; i++) k = (key & (1 << i)) ? ((k << 1) | 1) >>> 0 : (k << 1) >>> 0
  k = (k + sessionId) >>> 0
  const b = Buffer.alloc(4)
  b.writeUInt32LE(k)
  const x = Buffer.from([b[0] ^ 0x5a, b[1] ^ 0x4b, b[2] ^ 0x53, b[3] ^ 0x4f]) // 'Z','K','S','O'
  const swapped = Buffer.alloc(4)
  swapped.writeUInt16LE(x.readUInt16LE(2), 0)
  swapped.writeUInt16LE(x.readUInt16LE(0), 2)
  const B = ticks & 0xff
  return Buffer.from([swapped[0] ^ B, swapped[1] ^ B, B, swapped[3] ^ B])
}

const pad = n => String(n).padStart(2, '0')
/** Date (hora local del proceso = hora del reloj) -> 'YYYY-MM-DD HH:MM:SS'. */
export function toLocalString(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export class ZkDeviceError extends Error {
  constructor(message, code) {
    super(message)
    this.code = code
  }
}

export function createZkClient({ ip, port = 4370, commKey = 0, timeoutMs = 15000 }) {
  const where = `${ip}:${port}`

  async function withDevice(fn) {
    const dev = new Zkteco(ip, port, timeoutMs, 4000)
    const tcp = dev.ztcp
    try {
      try {
        await tcp.createSocket()
      } catch {
        throw new ZkDeviceError(`No se pudo conectar con el reloj en ${where}. Revisa que esté encendido y en la misma red.`, 'ZK_UNREACHABLE')
      }
      const reply = await tcp.executeCmd(CMD_CONNECT, '')
      let code = reply?.readUInt16LE(0)
      if (code === CMD_ACK_UNAUTH) {
        const auth = await tcp.executeCmd(CMD_AUTH, makeCommKey(Number(commKey) || 0, tcp.sessionId))
        code = auth?.readUInt16LE(0)
        if (code !== CMD_ACK_OK) {
          throw new ZkDeviceError('El reloj rechazó la clave de comunicación (ZK_COMM_KEY en backend/.env).', 'ZK_AUTH_FAILED')
        }
      } else if (code !== CMD_ACK_OK) {
        throw new ZkDeviceError(`El reloj respondió de forma inesperada al conectar (código ${code}).`, 'ZK_PROTOCOL')
      }
      dev.connectionType = 'tcp'
      return await fn(dev)
    } catch (err) {
      if (err instanceof ZkDeviceError) throw err
      throw new ZkDeviceError(`Error de comunicación con el reloj en ${where}: ${err?.message || err}`, 'ZK_PROTOCOL')
    } finally {
      try { await dev.disconnect() } catch { /* ya desconectado */ }
    }
  }

  return {
    where,

    /** Lee usuarios, marcaciones y hora del reloj. No modifica nada. */
    async read() {
      return withDevice(async dev => {
        // La hora se pide primero: después de descargar las marcaciones algunos
        // relojes responden mal a este comando.
        let deviceTime = null
        try {
          const t = await dev.getTime()
          if (t instanceof Date && !Number.isNaN(t.getTime())) deviceTime = t
        } catch { /* algunos modelos no informan la hora */ }
        const usersRes = await dev.getUsers()
        const logsRes = await dev.getAttendances()

        const users = (usersRes?.data || []).map(u => ({ codigo: String(u.userId ?? '').trim(), nombre: String(u.name ?? '').trim() }))
        const records = (logsRes?.data || [])
          .map(r => {
            const date = new Date(r.record_time)
            if (Number.isNaN(date.getTime())) return null
            return {
              codigo: String(r.user_id ?? '').trim(),
              fechaHora: toLocalString(date),
              tipoVerificacion: Number.isFinite(r.type) ? r.type : null,
              estadoReloj: Number.isFinite(r.state) ? r.state : null
            }
          })
          .filter(r => r && r.codigo)
        return { users, records, deviceTime }
      })
    },

    /** Ficha del reloj (modelo, serie, firmware, capacidad...). Solo lectura. */
    async info() {
      return withDevice(async dev => {
        // Cada dato se pide aparte: algunos modelos no responden a todos.
        const ask = async fn => { try { const v = await fn(); return typeof v === 'string' ? v.trim() || null : v ?? null } catch { return null } }
        const counts = await ask(() => dev.getInfo())
        const time = await ask(() => dev.getTime())
        return {
          nombre: await ask(() => dev.getDeviceName()),
          plataforma: await ask(() => dev.getPlatform()),
          serie: await ask(() => dev.getSerialNumber()),
          firmware: await ask(() => dev.getFirmware()),
          mac: await ask(() => dev.getMacAddress()),
          fabricante: await ask(() => dev.getVendor()),
          usuarios: counts?.userCounts ?? null,
          marcaciones: counts?.logCounts ?? null,
          capacidadMarcaciones: counts?.logCapacity ?? null,
          hora: time instanceof Date && !Number.isNaN(time.getTime()) ? toLocalString(time) : null
        }
      })
    },

    /** Ajusta la hora del reloj a la hora indicada (por defecto, la del servidor). */
    async setTime(date = new Date()) {
      return withDevice(async dev => {
        await dev.setTime(date)
        return true
      })
    }
  }
}

/**
 * ¿Hay un reloj ZKTeco en esta dirección? Abre la conexión y hace el saludo del
 * protocolo, sin leer ni cambiar nada. requiereClave = el reloj pide clave de comunicación.
 */
export async function probeZk(ip, port = 4370, timeoutMs = 2500) {
  const dev = new Zkteco(ip, port, timeoutMs, 4000)
  const tcp = dev.ztcp
  try {
    await tcp.createSocket()
    const reply = await tcp.executeCmd(CMD_CONNECT, '')
    const code = reply?.readUInt16LE(0)
    if (code === CMD_ACK_OK || code === CMD_ACK_UNAUTH) return { ip, port, esReloj: true, requiereClave: code === CMD_ACK_UNAUTH }
    return { ip, port, esReloj: false }
  } catch {
    return { ip, port, esReloj: false }
  } finally {
    try { await dev.disconnect() } catch { /* ya desconectado */ }
  }
}

