import net from 'node:net'
import os from 'node:os'
import { probeZk } from './zkClient.js'

// Búsqueda de relojes ZKTeco en la red local: revisa quién tiene abierto el
// puerto 4370 en las redes de esta PC y confirma con el saludo del protocolo.
// Solo pregunta; no lee marcaciones ni cambia nada en ningún equipo.

const ZK_PORT = 4370
const VIRTUAL_ADAPTER = /vethernet|vmware|virtualbox|vbox|hyper-v|wsl|docker|tailscale|zerotier|hamachi|loopback|vpn/i

/** Redes IPv4 de esta PC (como /24: hasta 254 equipos cada una). */
export function localSubnets(interfaces = os.networkInterfaces()) {
  const seen = new Set()
  const nets = []
  for (const [name, list] of Object.entries(interfaces)) {
    // Adaptadores virtuales (máquinas virtuales, WSL, VPN): ahí no hay relojes.
    if (VIRTUAL_ADAPTER.test(name)) continue
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue
      if (a.internal || a.address.startsWith('169.254.')) continue
      const base = a.address.split('.').slice(0, 3).join('.')
      if (seen.has(base)) continue
      seen.add(base)
      nets.push({ base, propia: a.address })
    }
  }
  return nets
}

function portOpen(ip, port, timeoutMs) {
  return new Promise(resolve => {
    const socket = net.connect({ host: ip, port })
    const done = ok => { socket.destroy(); resolve(ok) }
    socket.setTimeout(timeoutMs, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

async function mapLimit(items, limit, fn) {
  const out = []
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx]) }
  }))
  return out
}

/**
 * Busca relojes en la red local. Devuelve [{ ip, port, requiereClave }].
 * Tarda pocos segundos (se consulta a muchos equipos a la vez).
 */
export async function discoverDevices({ subnets = localSubnets(), timeoutMs = 500, extra = [] } = {}) {
  const ips = new Set(extra.filter(Boolean))
  for (const { base, propia } of subnets) {
    for (let h = 1; h <= 254; h++) {
      const ip = `${base}.${h}`
      if (ip !== propia) ips.add(ip)
    }
  }
  const open = (await mapLimit([...ips], 96, async ip => ((await portOpen(ip, ZK_PORT, timeoutMs)) ? ip : null))).filter(Boolean)
  const probes = await mapLimit(open, 8, ip => probeZk(ip, ZK_PORT))
  return {
    redes: subnets.map(s => `${s.base}.0/24`),
    relojes: probes.filter(p => p.esReloj).map(p => ({ ip: p.ip, port: p.port, requiereClave: p.requiereClave }))
  }
}
