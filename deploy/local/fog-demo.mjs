// Disposable local presentation. Never loads repository environment files.
import { mkdtempSync, cpSync, symlinkSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes, createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { createRequire } from 'node:module'
const root = fileURLToPath(new URL('../../', import.meta.url))
const require = createRequire(join(root, 'backend/package.json'))
const mysql = require('mysql2/promise'), bcrypt = require('bcryptjs')
const dir = mkdtempSync(join(tmpdir(), 'hr-fog-demo-'))
const name = 'hr-fog-demo-' + randomBytes(6).toString('hex')
const password = randomBytes(24).toString('hex'), login = randomBytes(18).toString('base64url')
const children = [], env = { PATH: process.env.PATH, HOME: dir, TMPDIR: tmpdir(), NODE_ENV: 'development' }
let pool, created = false, closing = false
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore','pipe','pipe'] })
async function cleanup() {
  if (closing) return
  closing = true
  for (const child of children) child.kill('SIGTERM')
  await Promise.all(children.map(child => child.exitCode !== null || child.signalCode !== null ? null : new Promise(resolve => child.once('exit', resolve))))
  if (pool) await pool.end()
  if (created) docker('rm', '-f', name)
  rmSync(dir, { recursive: true, force: true })
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void cleanup().then(() => process.exit(0)) })
try {
  // Copy code only, so backend dotenv cannot find the repository .env.
  for (const folder of ['backend/src', 'fog/src', 'fog/config', 'app', 'components', 'hooks', 'lib', 'services', 'utils', 'public']) cpSync(join(root, folder), join(dir, folder), { recursive: true })
  for (const file of ['backend/package.json', 'fog/package.json', 'package.json', 'next.config.mjs', 'tsconfig.json', 'postcss.config.mjs', 'next-env.d.ts']) cpSync(join(root, file), join(dir, file))
  symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'))
  symlinkSync(join(root, 'backend/node_modules'), join(dir, 'backend/node_modules'))
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(dir,'tls.key'),'-out',join(dir,'tls.crt'),'-days','2','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' })
  docker('run','-d','--name',name,'--label','hr-fog-demo='+name,'-p','127.0.0.1:33060:3306','--tmpfs','/var/lib/mysql:rw,size=512m','-e','MYSQL_ROOT_PASSWORD='+password,'-e','MYSQL_DATABASE=fog_demo','-e','MYSQL_USER=fog_demo','-e','MYSQL_PASSWORD='+password,'mysql:8.4.13@sha256:dda33f32f0a2dce4cdbf3ffc3ea4db2a99d8f3fa4f22ad41986995f5b9fa46e5')
  created = true
  pool = mysql.createPool({ host: '127.0.0.1', port: 33060, user: 'fog_demo', password, database: 'fog_demo', multipleStatements: true })
  let ready = false
  for (let i=0;i<90;i++) { try { await pool.query('SELECT 1'); ready=true; break } catch { await new Promise(r=>setTimeout(r,1000)) } }
  if (!ready) throw new Error('Disposable MySQL not ready')
  const schema = readFileSync(join(root,'database/schema.sql'),'utf8').replace(/CREATE DATABASE IF NOT EXISTS sistema_rrhh[\s\S]*?;/, '').replace(/USE sistema_rrhh;/,'')
  await pool.query(schema)
  await pool.query('ALTER TABLE usuarios ADD COLUMN debe_cambiar_clave TINYINT NOT NULL DEFAULT 0')
  await pool.query('DELETE FROM usuarios')
  for (const [username,role] of [['demo_admin','Administrador'],['demo_rrhh','RRHH']]) await pool.execute('INSERT INTO usuarios(nombre,username,email,password_hash,rol,estado) VALUES(?,?,?,?,?,?)',[username,username,username+'@example.invalid',await bcrypt.hash(login,10),role,'Activo'])
  for (const file of ['010_fog_ingestion.sql','011_fog_monitoring.sql']) await pool.query(readFileSync(join(root,'database/migrations',file),'utf8'))
  const nodes = ['arequipa','lima','cusco']
  const tokens = nodes.map(node=>node+'.'+randomBytes(32).toString('base64url'))
  const registry = nodes.map((node,i)=>({keyId:node,nodeId:'fog-'+node,branchId:node,deviceIds:['sim-'+node],tokenHashes:[createHash('sha256').update(tokens[i]).digest('hex')]}))
  writeFileSync(join(dir,'credentials.txt'),'demo_admin / demo_rrhh\nPassword: '+login+'\n',{mode:0o600})
  const backendEnv = { ...env, DB_HOST:'127.0.0.1',DB_PORT:'33060',DB_USER:'fog_demo',DB_PASSWORD:password,DB_NAME:'fog_demo',JWT_SECRET:randomBytes(32).toString('hex'),FOG_INGESTION_ENABLED:'true',FOG_INGESTION_NODE_AUTH_JSON:JSON.stringify(registry),FOG_HEARTBEAT_FRESHNESS_MS:'10000' }
  writeFileSync(join(dir,'backend/demo.mjs'), `import https from 'node:https';import {readFileSync} from 'node:fs';import {createApp} from './src/app.js';import {createFogRuntime} from './src/fog/runtime.js';import pool from './src/config/db.js';const app=createApp({fogRouter:createFogRuntime({pool,nodeAuthJson:process.env.FOG_INGESTION_NODE_AUTH_JSON})});app.listen(3433,'127.0.0.1');https.createServer({key:readFileSync('../tls.key'),cert:readFileSync('../tls.crt')},app).listen(3444,'127.0.0.1');`)
  const launch = (args, cwd, settings) => { const child=spawn(process.execPath,args,{cwd,env:settings,stdio:'inherit'});children.push(child);return child }
  launch(['demo.mjs'],join(dir,'backend'),backendEnv)
  const fogEnvs = nodes.map((node,i)=>({...env,FOG_NODE_ID:'fog-'+node,FOG_BRANCH_ID:node,FOG_DEVICE_ID:'sim-'+node,FOG_DB_PATH:join(dir,node+'.sqlite'),FOG_SYNC_ENABLED:'true',FOG_SYNC_URL:'https://localhost:3444/api/fog/v1/events/batch',FOG_SYNC_TOKEN:tokens[i],NODE_EXTRA_CA_CERTS:join(dir,'tls.crt'),FOG_HEARTBEAT_INTERVAL_MS:'2000',FOG_SYNC_INTERVAL_MS:'1000'}))
  for (const settings of fogEnvs) { execFileSync(process.execPath,['fog/src/cli.js','generate','--count','100'],{cwd:dir,env:settings,stdio:'ignore'});launch(['fog/src/cli.js','serve'],dir,settings) }
  // Restarting this Lima agent with an unreachable URL interrupts actual transport,
  // while local processing and its existing SQLite volume remain available.
  writeFileSync(join(dir,'lima-env.json'),JSON.stringify(fogEnvs[1]),{mode:0o600})
  writeFileSync(join(dir,'lima-operations.mjs'),`import {readFileSync} from 'node:fs';import {execFileSync} from 'node:child_process';const env=JSON.parse(readFileSync('./lima-env.json'));const mode=process.argv[2];if(mode==='offline'||mode==='online'){process.kill(Number(process.argv[3]),'SIGTERM');if(mode==='offline')env.FOG_SYNC_URL='https://127.0.0.1:3445/api/fog/v1/events/batch';const {spawn}=await import('node:child_process');const child=spawn(process.execPath,['fog/src/cli.js','serve'],{env,stdio:'inherit'});console.log('Lima PID',child.pid)}else execFileSync(process.execPath,['fog/src/cli.js',...(mode==='generate'?['generate','--count','100','--start-index','100']:['status'])],{env,stdio:'inherit'});`)
  launch([join(root,'node_modules/next/dist/bin/next'),'dev','--webpack','--hostname','127.0.0.1','--port','3100'],dir,{...env,BACKEND_URL:'http://127.0.0.1:3433'})
  console.log('Local UI: http://127.0.0.1:3100; credentials: '+join(dir,'credentials.txt'))
  console.log('Demo workspace: '+dir+'; Lima PID: '+children[2].pid+'; Ctrl-C removes the disposable environment.')
} catch (error) { console.error('Local demo failed; check local prerequisites and port availability. No credential values are logged.'); await cleanup();process.exitCode=1 }
