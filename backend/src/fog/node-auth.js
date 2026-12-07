import { normalizeDevicePolicies, createDeviceAuthorizer } from '../../../fog/src/contracts/device-policy.js'
import { createHash, timingSafeEqual } from 'node:crypto'

export const hashNodeToken = token => createHash('sha256').update(token).digest('hex')

/** Registry is injected configuration, not a credential file on an EC2 instance. */
export function createNodeAuthenticator(entries) {
  if (!Array.isArray(entries) || !entries.length) throw new TypeError('Node authentication registry required')
  createDeviceAuthorizer(entries)
  const registry = new Map()
  for (const entry of entries) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(entry.keyId) || registry.has(entry.keyId) ||
        typeof entry.nodeId !== 'string' || !entry.nodeId || typeof entry.branchId !== 'string' || !entry.branchId ||
        !Array.isArray(entry.deviceIds) || !entry.deviceIds.length || entry.deviceIds.some(id => typeof id !== 'string' || !id) ||
        !Array.isArray(entry.tokenHashes) || !entry.tokenHashes.length || entry.tokenHashes.length > 2 ||
        entry.tokenHashes.some(hash => !/^[a-f0-9]{64}$/.test(hash))) throw new TypeError('Invalid node registry configuration')
    registry.set(entry.keyId, { ...structuredClone(entry), devicePolicies: normalizeDevicePolicies(entry) })
  }
  const dummy = Buffer.alloc(32)
  return header => {
    const match = /^Bearer ([a-zA-Z0-9_-]{1,64})\.([a-zA-Z0-9_-]{43,128})$/.exec(header || '')
    if (!match) return null
    const entry = registry.get(match[1])
    const digest = Buffer.from(hashNodeToken(match[1] + '.' + match[2]), 'hex')
    let valid = false
    for (const hash of entry?.tokenHashes || [dummy.toString('hex')]) valid = timingSafeEqual(digest, Buffer.from(hash, 'hex')) || valid
    return valid && entry ? { nodeId: entry.nodeId, branchId: entry.branchId, deviceIds: [...entry.deviceIds], devicePolicies: structuredClone(entry.devicePolicies) } : null
  }
}
