import assert from 'node:assert/strict'
import { randomBytes, createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = new URL('../../../', import.meta.url).pathname
const dir = mkdtempSync(join(tmpdir(), 'hr-fog-cloud-'))
const project = 'hr-fog-cloud-' + randomBytes(6).toString('hex')
const token = node => node + '.' + randomBytes(32).toString('base64url')
const tokens = Object.fromEntries(['arequipa', 'lima', 'cusco'].map(node => [node, token(node)]))
const registry = Object.entries(tokens).map(([node, value]) => ({ keyId: node, nodeId: 'fog-' + node,
  branchId: node, deviceIds: ['sim-' + node], tokenHashes: [createHash('sha256').update(value).digest('hex')] }))
const settings = {
  FOG_TEST_DIR: dir, FOG_TEST_MYSQL_PASSWORD: randomBytes(24).toString('hex'),
  FOG_TEST_ROOT_PASSWORD: randomBytes(24).toString('hex'), FOG_TEST_MARKER: randomBytes(32).toString('hex'),
  FOG_TEST_AUTH_JSON: JSON.stringify(registry), FOG_INGESTION_TEST_IMAGE: project + ':ingestion',
  FOG_TEST_IMAGE: project + ':fog', FOG_TEST_SYNC_ENABLED: 'false',
  ...Object.fromEntries(Object.entries(tokens).map(([node, value]) => ['FOG_TEST_TOKEN_' + node.toUpperCase(), value]))
}
const env = { ...process.env, ...settings }
const openssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' })
const docker = (...args) => execFileSync('docker', args, { cwd: root, env, encoding: 'utf8', timeout: 240000, maxBuffer: 16 * 1024 * 1024 })
const base = ['compose', '--env-file', '/dev/null', '-p', project, '-f', root + 'fog/compose.sync-test.yaml']
const compose = (...args) => docker(...base, ...args)
let started = false
try {
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '2', '-subj', '/CN=Fog disposable test CA')
  openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'server.key', '-out', 'server.csr', '-subj', '/CN=ingestion')
  writeFileSync(join(dir, 'extensions.cnf'), 'subjectAltName=DNS:ingestion,DNS:localhost\nextendedKeyUsage=serverAuth\n')
  openssl('x509', '-req', '-in', 'server.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'server.crt', '-days', '2', '-extfile', 'extensions.cnf')
  writeFileSync(join(dir, 'guard.sql'), `CREATE TABLE fog_test_guard (marker CHAR(64) NOT NULL); INSERT INTO fog_test_guard VALUES ('${settings.FOG_TEST_MARKER}');\n`)
  assert.equal(docker('ps', '-aq', '--filter', 'label=com.docker.compose.project=' + project).trim(), '')
  console.log(JSON.stringify({ event: 'isolated_integration_started', project }))
  compose('build', 'ingestion', 'arequipa')
  started = true
  compose('up', '-d', '--no-build', '--wait', '--wait-timeout', '180')
  console.log(compose('exec', '-T', 'ingestion', 'node', '--test', 'backend/test/fog/ingestion.test.js'))
  console.log('PASS Stage 4.6: isolated HTTPS and real MySQL ingestion')
  compose('exec', '-T', 'ingestion', 'node', '--input-type=module', '-e',
    "import {isolatedPool} from './backend/test/fog/support/isolation.js';const p=await isolatedPool();await p.query('DELETE FROM fog_event_identifiers');await p.query('DELETE FROM fog_ingested_events');await p.end()")
  const nodes = ['arequipa', 'lima', 'cusco']
  const json = text => JSON.parse(text.trim().split('\n').at(-1))
  const cli = (node, ...args) => json(compose('exec', '-T', node, 'node', 'src/cli.js', ...args))
  const status = node => cli(node, 'status')
  const monitoring = () => json(compose('exec', '-T', 'ingestion', 'node', '--input-type=module', '-e',
    "import {isolatedPool} from './backend/test/fog/support/isolation.js';import {FogMonitoring} from './backend/src/fog/monitoring.js';const p=await isolatedPool();console.log(JSON.stringify(await new FogMonitoring({pool:p,registry:JSON.parse(process.env.FOG_INGESTION_NODE_AUTH_JSON),freshnessMs:1000}).read()));await p.end()"))
  const cloudCount = () => Number(compose('exec', '-T', 'ingestion', 'node', '--input-type=module', '-e',
    "import {isolatedPool} from './backend/test/fog/support/isolation.js';const p=await isolatedPool();const [r]=await p.query('SELECT COUNT(*) AS n FROM fog_ingested_events');console.log(r[0].n);await p.end()").trim())
  const waitFor = async (predicate, label) => {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    throw new Error('Timed out: ' + label)
  }
  for (const node of nodes) {
    assert.equal(cli(node, 'generate', '--count', '100').processing.stored, 100)
    assert.equal(status(node).storage.pending, 100)
  }
  assert.equal(cloudCount(), 0)
  env.FOG_TEST_SYNC_ENABLED = 'true'
  compose('up', '-d', '--no-build', '--force-recreate', '--wait', '--wait-timeout', '60', ...nodes)
  await waitFor(() => nodes.every(node => status(node).storage.pending === 0), 'initial acceptance')
  assert.equal(cloudCount(), 300)
  assert.equal(nodes.reduce((n, node) => n + status(node).storage.events, 0), 300)
  console.log('PASS 300 local events -> 300 unique MySQL events; zero pending valid events')
  await waitFor(() => monitoring().summary.online === 3, 'all heartbeats')
  const limaId = compose('ps', '-q', 'lima').trim()
  const network = project + '_lima-link'
  docker('network', 'disconnect', network, limaId)
  assert.equal(cli('lima', 'generate', '--count', '100', '--start-index', '100').processing.stored, 100)
  await new Promise(resolve => setTimeout(resolve, 1000))
  assert.equal(status('lima').storage.events, 200)
  assert.equal(status('lima').storage.pending, 100)
  assert.equal(cloudCount(), 300)
  for (const node of ['arequipa', 'cusco']) {
    assert.equal(cli(node, 'generate', '--count', '100').processing.duplicates, 100)
    assert.equal(status(node).storage.accepted, 100)
  }
  console.log('PASS actual Lima network disconnection: 100 new events processed/pending; other nodes remain operational')
  await waitFor(() => monitoring().nodes.find(n => n.nodeId === 'fog-lima').stale, 'stale Lima telemetry')
  console.log('PASS disconnected Lima telemetry becomes stale while local CLI reports actual pending events')
  docker('network', 'connect', network, limaId)
  await waitFor(() => status('lima').storage.pending === 0, 'Lima automatic recovery')
  assert.equal(cloudCount(), 400)
  await waitFor(() => { const n = monitoring().nodes.find(n => n.nodeId === 'fog-lima'); return !n.stale && n.report.metrics.pending === 0 && n.report.metrics.events === 200 }, 'fresh recovered Lima heartbeat')
  console.log('PASS fresh recovered Lima heartbeat reports 200 local, 200 accepted and zero pending')
  for (const node of nodes) assert.equal(cli(node, 'generate', '--count', '100').processing.duplicates, 100)
  compose('restart', 'lima')
  await waitFor(() => { try { return status('lima').storage.accepted === 200 } catch { return false } }, 'restart')
  assert.equal(cloudCount(), 400)
  assert.equal(status('lima').storage.events, 200)
  console.log('PASS automatic recovery, 400 unique MySQL events, replay without duplicates and agent restart persistence')
} finally {
  if (started) {
    const volumes = docker('volume', 'ls', '-q', '--filter', 'label=com.docker.compose.project=' + project).trim().split('\n').filter(Boolean)
    for (const name of volumes) assert.equal(JSON.parse(docker('volume', 'inspect', name))[0].Labels['com.docker.compose.project'], project)
    compose('down', '--volumes', '--remove-orphans')
  }
  rmSync(dir, { recursive: true, force: true })
}
