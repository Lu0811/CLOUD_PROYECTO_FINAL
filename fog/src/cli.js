#!/usr/bin/env node
import { existsSync } from 'node:fs'
import { setTimeout } from 'node:timers/promises'
import { loadConfig } from './config.js'
import { SqliteStore } from './storage/sqlite-store.js'
import { SimulatedDevice, SIMULATION_SCENARIOS } from './adapters/simulated-device.js'
import { LocalProcessor } from './processing/local-processor.js'
import { FogAgent } from './agent.js'

function parseArgs(args, defaults) {
  const options = { count: defaults.batchSize, runId: defaults.runId, startIndex: 0, scenario: 'valid', repeatEvery: 0 }
  const flags = { '--count': 'count', '--run-id': 'runId', '--start-index': 'startIndex', '--scenario': 'scenario', '--repeat-every': 'repeatEvery' }
  for (let i = 0; i < args.length; i += 2) {
    const key = flags[args[i]]
    if (!key || args[i + 1] === undefined) throw new TypeError('Unknown or incomplete CLI option')
    options[key] = ['count', 'startIndex', 'repeatEvery'].includes(key) ? Number(args[i + 1]) : args[i + 1]
  }
  if (!SIMULATION_SCENARIOS.includes(options.scenario)) throw new TypeError('Unsupported scenario')
  return options
}

async function main() {
  const command = process.argv[2] || 'serve'
  if (!['once', 'generate', 'serve', 'poll', 'status', 'health'].includes(command)) throw new TypeError('Expected once, generate, serve, poll, status or health')
  const config = loadConfig()
  const options = parseArgs(process.argv.slice(3), config)
  const log = data => console.log(JSON.stringify({ time: new Date().toISOString(), nodeId: config.nodeId,
    branchId: config.branchId, deviceId: config.deviceId, ...data }))
  if (['status', 'health'].includes(command) && !existsSync(config.dbPath)) throw new Error('Storage not initialized')
  const store = new SqliteStore({ path: config.dbPath, nodeId: config.nodeId, branchId: config.branchId })
  let agent
  const abort = new AbortController()
  const stop = () => abort.abort()
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  try {
    if (['status', 'health'].includes(command)) {
      log({ event: 'status', storage: store.getCounters(), settings: store.getSettings(), cloudSync: 'not_implemented' })
      return
    }
    const adapter = new SimulatedDevice({ ...config, workers: config.catalog.workers.map(worker => worker.id) })
    const processor = new LocalProcessor({ ...config, store })
    agent = new FogAgent({ adapter, processor, store, logger: log })
    if (['once', 'generate'].includes(command)) {
      await agent.runOnce({ ...options, signal: abort.signal })
    } else {
      log({ event: 'ready', mode: command, storage: store.getCounters(), cloudSync: 'not_implemented' })
      // serve remains idle for explicit CLI generation. poll rereads a fixed deterministic device history.
      if (command === 'poll') await agent.runOnce({ ...options, signal: abort.signal })
      while (!abort.signal.aborted) {
        try { await setTimeout(config.pollIntervalMs, undefined, { signal: abort.signal }) } catch (error) {
          if (error.name !== 'AbortError') throw error
          break
        }
        if (command === 'poll' && !abort.signal.aborted) await agent.runOnce({ ...options, signal: abort.signal })
      }
      log({ event: 'shutdown', storage: store.getCounters() })
    }
  } finally {
    process.removeListener('SIGTERM', stop)
    process.removeListener('SIGINT', stop)
    if (agent) await agent.close()
    else store.close()
  }
}

main().catch(error => {
  // Deliberately omit payloads, raw errors and environment values.
  console.error(JSON.stringify({ event: 'agent_failed', code: error.code || 'AGENT_ERROR' }))
  process.exitCode = 1
})
