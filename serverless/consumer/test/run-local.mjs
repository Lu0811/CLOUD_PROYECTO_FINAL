// Own disposable Docker database only; no environment or production DB imports.
import { randomBytes } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../../../',import.meta.url)), name='hr-consumer-test-'+randomBytes(6).toString('hex')
const password=randomBytes(32).toString('hex'), marker=randomBytes(32).toString('hex')
const docker=(...args)=>execFileSync('docker',args,{stdio:['ignore','pipe','pipe'],encoding:'utf8'})
let created=false
try {
 docker('run','-d','--name',name,'-p','127.0.0.1:33061:3306','--tmpfs','/var/lib/mysql:rw,size=512m','-e','MYSQL_ROOT_PASSWORD='+password,'-e','MYSQL_DATABASE=fog_processing_test','-e','MYSQL_USER=fog_test','-e','MYSQL_PASSWORD='+password,'mysql:8.4.13@sha256:dda33f32f0a2dce4cdbf3ffc3ea4db2a99d8f3fa4f22ad41986995f5b9fa46e5','--skip-log-bin');created=true
 const result=spawnSync(process.execPath,['--test',process.argv[2] || 'serverless/consumer/test/consumer.test.js'],{cwd:root,env:{PATH:process.env.PATH,NODE_ENV:'test',FOG_CONSUMER_TEST_PASSWORD:password,FOG_CONSUMER_TEST_MARKER:marker},stdio:'inherit'})
 if(result.status!==0)process.exitCode=1
} finally {if(created)docker('rm','-f',name)}
