import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync, spawn } from 'node:child_process'
import { loadConfig } from '../src/config.js'

const cli = new URL('../src/cli.js', import.meta.url).pathname
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'hr-fog-agent-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { FOG_NODE_ID: 'fog-arequipa', FOG_BRANCH_ID: 'arequipa', FOG_DEVICE_ID: 'sim-arequipa',
    FOG_DB_PATH: join(dir, 'events.sqlite'), FOG_POLL_INTERVAL_MS: '100' }
}
function call(env, ...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { env, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim().split('\n').map(line => JSON.parse(line)).at(-1)
}

test('CLI generates offline with its own config, replays, rejects invalids, and reports persisted status', t => {
  const env = fixture(t)
  const first = call(env, 'once', '--count', '100', '--repeat-every', '10')
  assert.equal(first.processing.received, 110)
  assert.equal(first.processing.stored, 100)
  assert.equal(first.processing.duplicates, 10)
  assert.equal(first.storage.pending, 100)
  assert.equal(call(env, 'generate', '--count', '100').processing.duplicates, 100)
  const bad = call(env, 'generate', '--count', '3', '--scenario', 'invalid-timestamp')
  assert.equal(bad.processing.rejected, 3)
  const status = call(env, 'status')
  assert.equal(status.storage.events, 100)
  assert.equal(status.storage.outbox, 100)
  assert.equal(status.cloudSync, 'not_implemented')
  assert.equal(status.settings.foreignKeys, true)
})

test('configuration is required and invalid catalog/simulation settings fail safely', t => {
  const env = fixture(t)
  assert.throws(() => loadConfig({}), { code: 'INVALID_EVENT' })
  assert.throws(() => loadConfig({ ...env, FOG_BATCH_SIZE: 'not-a-number' }), TypeError)
  assert.throws(() => loadConfig({ ...env, FOG_DEVICE_TYPE: 'zkteco' }), TypeError)
  const missing = spawnSync(process.execPath, [cli, 'health'], { env, encoding: 'utf8' })
  assert.equal(missing.status, 1)
  assert.deepEqual(JSON.parse(missing.stderr), { event: 'agent_failed', code: 'AGENT_ERROR' })
})

test('long-running polling replays a bounded history idempotently and shuts down gracefully', async t => {
  const env = fixture(t)
  const child = spawn(process.execPath, [cli, 'poll', '--count', '4'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = '', errors = '', stopped = false
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', data => { errors += data })
  const timeout = setTimeout(() => child.kill('SIGKILL'), 6000)
  t.after(() => { clearTimeout(timeout); child.kill('SIGKILL') })
  child.stdout.on('data', data => {
    output += data
    if (!stopped && output.split('\n').filter(line => line.includes('batch_completed')).length >= 2) {
      stopped = true; child.kill('SIGTERM')
    }
  })
  const exit = await new Promise((resolve, reject) => { child.on('error', reject); child.on('close', (code, signal) => resolve({ code, signal })) })
  clearTimeout(timeout)
  assert.deepEqual(exit, { code: 0, signal: null }, errors)
  const lines = output.trim().split('\n').map(line => JSON.parse(line))
  const batches = lines.filter(line => line.event === 'batch_completed')
  assert.equal(batches[0].processing.stored, 4)
  assert.equal(batches[1].processing.duplicates, 4)
  assert.equal(lines.at(-1).event, 'shutdown')
  assert.equal(call(env, 'status').storage.pending, 4)
})
