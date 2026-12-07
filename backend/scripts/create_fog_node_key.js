// Offline provisioning only. No database, dotenv, AWS or administrative credentials.
import { randomBytes } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hashNodeToken } from '../src/fog/node-auth.js'

const args = process.argv.slice(2)
const options = {}
for (let i = 0; i < args.length; i += 2) {
  if (!['--key-id', '--node-id', '--branch-id', '--device-id', '--output-dir'].includes(args[i]) || !args[i + 1]) throw new Error('Expected explicit provisioning options')
  options[args[i]] = args[i + 1]
}
for (const name of ['--key-id', '--node-id', '--branch-id', '--device-id']) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(options[name] || '')) throw new Error('Invalid node identity')
}
if (!options['--output-dir']) throw new Error('A protected output directory is required')
const directory = join(options['--output-dir'], options['--key-id'])
mkdirSync(directory, { recursive: false, mode: 0o700 })
const token = options['--key-id'] + '.' + randomBytes(32).toString('base64url')
const registry = { keyId: options['--key-id'], nodeId: options['--node-id'], branchId: options['--branch-id'],
  deviceIds: [options['--device-id']], tokenHashes: [hashNodeToken(token)] }
writeFileSync(join(directory, 'node.token'), token + '\n', { mode: 0o600, flag: 'wx' })
writeFileSync(join(directory, 'registry.json'), JSON.stringify(registry, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
console.log('Node token and hashed registry written to the requested protected directory; no credential printed.')
