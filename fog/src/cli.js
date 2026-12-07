#!/usr/bin/env node
import { reportHeartbeat } from './sync/heartbeat.js'
import { existsSync } from 'node:fs'
import { setTimeout } from 'node:timers/promises'
import { loadConfig } from './config.js'
import { SqliteStore } from './storage/sqlite-store.js'
import { SimulatedDevice, SIMULATION_SCENARIOS } from './adapters/simulated-device.js'
import { AdmsDevice } from './adapters/adms-device.js'
import { PhysicalReceiver } from './processing/physical-receiver.js'
import { LocalProcessor } from './processing/local-processor.js'
import { FogAgent } from './agent.js'
import { HttpSyncAdapter } from './sync/http-adapter.js'
import { SyncWorker } from './sync/worker.js'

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
  if (!['once', 'generate', 'serve', 'poll', 'status', 'health', 'sync', 'held', 'resume'].includes(command)) throw new TypeError('Unsupported CLI command')
  if (command === 'sync' && (process.argv.length > 4 || (process.argv[3] && process.argv[3] !== 'once'))) throw new TypeError('Expected sync once')
  const config = loadConfig()
  const options = ['resume', 'sync'].includes(command) ? {} : parseArgs(process.argv.slice(3), config)
  const log = data => console.log(JSON.stringify({ time: new Date().toISOString(), nodeId: config.nodeId,
    branchId: config.branchId, deviceId: config.deviceId, ...data }))
  if (['status', 'health'].includes(command) && !existsSync(config.dbPath)) throw new Error('Storage not initialized')
  const store = new SqliteStore({ path: config.dbPath, nodeId: config.nodeId, branchId: config.branchId })
  let agent, syncTask, heartbeatTask
  const abort = new AbortController()
  const stop = () => abort.abort()
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
  try {
    if (['status', 'health'].includes(command)) {
      log({ event: 'status', storage: store.getCounters(), settings: store.getSettings(), cloudSync: config.sync.enabled ? 'enabled' : 'disabled', delivery: store.getSyncCounters() })
      return
    }
    if (command === 'held') { log({ event: 'held_events', events: store.getHeld() }); return }
    if (command === 'resume') {
      if (process.argv[3] !== '--event-id' || !process.argv[4] || process.argv.length !== 5) throw new TypeError('Expected resume --event-id ID')
      store.resumeEvent(process.argv[4]); log({ event: 'event_resumed' }); return
    }
    const worker = config.sync.enabled ? new SyncWorker({ store,
      transport: new HttpSyncAdapter(config.sync), ...config.sync, logger: log }) : null
    if (command === 'sync') {
      if (!worker) throw new TypeError('Synchronization is disabled')
      await worker.runOnce({ signal: abort.signal }); return
    }
    if (worker && ['serve', 'poll'].includes(command)) {
      heartbeatTask = (async () => {
        while (!abort.signal.aborted) {
          const ok = await reportHeartbeat({ config, store, signal: abort.signal })
          log({ event: 'heartbeat_completed', delivered: ok })
          try { await setTimeout(config.sync.heartbeatIntervalMs, undefined, { signal: abort.signal }) }
          catch { break }
        }
      })()
      syncTask = (async () => {
        while (!abort.signal.aborted) {
          try { await worker.runOnce({ signal: abort.signal }) }
          catch { log({ event: 'sync_failed', code: 'SYNC_STORAGE_ERROR' }) }
          try { await setTimeout(config.sync.pollIntervalMs, undefined, { signal: abort.signal }) }
          catch (error) { if (error.name !== 'AbortError') throw error; break }
        }
      })()
    }
    const workerIds = config.catalog?.workers.map(worker => worker.id) || []
    let adapter
    if (config.deviceType === 'physical') {
      const receiver = new PhysicalReceiver({ ...config, store })
      adapter = new AdmsDevice({ ...config, port: config.admsPort, receiveBatch: events => receiver.receive(events), logger: log })
    } else {
      adapter = new SimulatedDevice({ ...config, workers: workerIds })
    }
    const processor = config.deviceType === 'simulated' ? new LocalProcessor({ ...config, store }) : null
    agent = new FogAgent({ adapter, processor, store, logger: log })
    if (config.deviceType === 'physical') {
      if (!['serve', 'poll'].includes(command)) throw new TypeError('Physical devices require serve or poll')
      await adapter.start()
    }
    if (['once', 'generate'].includes(command)) {
      await agent.runOnce({ ...options, signal: abort.signal })
    } else {
      log({ event: 'ready', mode: command, deviceType: config.deviceType, storage: store.getCounters(), cloudSync: config.sync.enabled ? 'enabled' : 'disabled', delivery: store.getSyncCounters() })
      if (config.deviceType === 'simulated' && command === 'poll') await agent.runOnce({ ...options, signal: abort.signal })
      while (!abort.signal.aborted) {
        try { await setTimeout(config.pollIntervalMs, undefined, { signal: abort.signal }) } catch (error) {
          if (error.name !== 'AbortError') throw error
          break
        }
        if (!abort.signal.aborted) {
          if (config.deviceType === 'simulated' && command === 'poll') {
            await agent.runOnce({ ...options, signal: abort.signal })
          }
        }
      }
      log({ event: 'shutdown', storage: store.getCounters() })
    }
  } finally {
    abort.abort()
    if (syncTask) await syncTask
    if (heartbeatTask) await heartbeatTask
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
