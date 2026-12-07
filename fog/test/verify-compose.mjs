// Explicit integration command, never part of the local node:test suite.
// Each run owns a unique Compose project, image tag and new disposable volumes.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { execFileSync } from 'node:child_process'
const root = new URL('../', import.meta.url).pathname
const project = 'hr-fog-test-' + randomBytes(6).toString('hex')
const image = project + ':stage4'
const env = { ...process.env, FOG_IMAGE: image }
const nodes = ['arequipa', 'lima', 'cusco']
const base = ['compose', '--env-file', '/dev/null', '-p', project, '-f', root + 'compose.yaml']
const docker = (...args) => execFileSync('docker', args, { env, encoding: 'utf8', timeout: 180000, maxBuffer: 8 * 1024 * 1024 })
const compose = (...args) => docker(...base, ...args)
const json = value => JSON.parse(value.trim().split('\n').at(-1))
const cli = (node, ...args) => json(compose('exec', '-T', node, 'node', 'src/cli.js', ...args))
const generate = (node, ...args) => cli(node, 'generate', '--run-id', 'stage45-validation', ...args)
const checkCounts = expected => {
  const actual = nodes.map(node => cli(node, 'status').storage)
  actual.forEach((counts, i) => {
    assert.equal(counts.events, expected[i])
    assert.equal(counts.outbox, expected[i])
    assert.equal(counts.pending, expected[i])
    assert.equal(counts.accepted, 0)
  })
  return actual.reduce((total, counts) => total + counts.events, 0)
}

assert.equal(docker('ps', '-aq', '--filter', 'label=com.docker.compose.project=' + project).trim(), '')
assert.equal(docker('volume', 'ls', '-q', '--filter', 'label=com.docker.compose.project=' + project).trim(), '')
console.log(JSON.stringify({ event: 'validation_started', project }))
try {
  compose('build', 'arequipa')
  compose('up', '-d', '--no-build', '--wait', '--wait-timeout', '60')
  const ids = nodes.map(node => compose('ps', '-q', node).trim())
  const info = JSON.parse(docker('inspect', ...ids))
  assert.equal(new Set(info.map(item => item.Image)).size, 1)
  assert.equal(new Set(info.map(item => item.Mounts.find(m => m.Destination === '/data').Name)).size, 3)
  for (const item of info) {
    assert.equal(item.HostConfig.NetworkMode, 'none')
    assert.equal(item.HostConfig.Privileged, false)
    assert.equal(item.Config.User, 'node')
    assert.equal(item.HostConfig.ReadonlyRootfs, true)
    assert.ok(!item.Config.Env.some(value => /^(AWS_|DATABASE_URL=|DB_PASSWORD=|JWT_SECRET=)/.test(value)))
  }
  for (const node of nodes) {
    const first = generate(node, '--count', '100')
    assert.equal(first.nodeId, 'fog-' + node)
    assert.equal(first.branchId, node)
    assert.equal(first.deviceId, 'sim-' + node)
    assert.equal(first.processing.stored, 100)
  }
  assert.equal(checkCounts([100, 100, 100]), 300)
  console.log('PASS three independent nodes: 100 events + 100 pending outbox each; 300 total')
  for (const node of nodes) {
    assert.equal(generate(node, '--count', '100').processing.duplicates, 100)
    for (const scenario of ['invalid-timestamp', 'unknown-worker', 'invalid-worker', 'wrong-node', 'wrong-branch', 'wrong-device']) {
      const result = generate(node, '--count', '3', '--scenario', scenario)
      assert.equal(result.processing.rejected, 3)
      assert.equal(result.processing.stored, 0)
    }
  }
  assert.equal(checkCounts([100, 100, 100]), 300)
  console.log('PASS replay without duplicates; 54 invalid/wrong-scope events rejected without outbox records')
  compose('restart')
  compose('up', '-d', '--no-build', '--wait', '--wait-timeout', '60')
  checkCounts([100, 100, 100])
  compose('up', '-d', '--no-build', '--force-recreate', '--wait', '--wait-timeout', '60')
  checkCounts([100, 100, 100])
  console.log('PASS restart and container recreation preserve all 300 events in their volumes')
  compose('stop', 'arequipa')
  for (const node of ['lima', 'cusco']) assert.equal(generate(node, '--count', '1', '--start-index', '100').processing.stored, 1)
  compose('start', 'arequipa')
  compose('up', '-d', '--no-build', '--wait', '--wait-timeout', '60')
  assert.equal(checkCounts([100, 101, 101]), 302)
  console.log('PASS Lima and Cusco each persisted a new event while Arequipa was stopped')
  const probe = `import net from 'node:net';
    const socket=net.connect({host:'1.1.1.1',port:443});
    socket.setTimeout(1000);
    socket.on('connect',()=>{ console.error('Unexpected network access');socket.destroy();process.exitCode=1 });
    socket.on('error',()=>{console.log('external-network-blocked');socket.destroy()});
    socket.on('timeout',()=>{console.log('external-network-blocked');socket.destroy()});`
  for (const node of nodes) assert.match(compose('exec', '-T', node, 'node', '--input-type=module', '-e', probe), /external-network-blocked/)
  console.log('PASS actual network namespace isolation and failed external TCP connections on all nodes')
  console.log(JSON.stringify({ event: 'validation_passed', initialEvents: 300, finalEvents: 302, project }))
} finally {
  // Only volumes explicitly labelled with our unique project may be removed.
  const names = docker('volume', 'ls', '-q', '--filter', 'label=com.docker.compose.project=' + project).trim().split('\n').filter(Boolean)
  for (const name of names) {
    const volume = JSON.parse(docker('volume', 'inspect', name))[0]
    assert.equal(volume.Labels['com.docker.compose.project'], project, 'Refusing unrelated volume cleanup')
  }
  compose('down', '--volumes', '--remove-orphans')
  console.log('Removed only disposable validation containers and project volumes: ' + project)
}
