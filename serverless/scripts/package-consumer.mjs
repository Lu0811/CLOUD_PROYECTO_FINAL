import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
const root = fileURLToPath(new URL('../../', import.meta.url)), build = join(root, 'serverless/build'), stage = join(build, 'consumer-stage')
rmSync(stage, { recursive: true, force: true }); mkdirSync(stage, { recursive: true })
const files = ['backend/package.json','serverless/consumer/package.json','serverless/consumer/package-lock.json','serverless/consumer/src',
  'backend/src/fog/mysql-repository.js','fog/src/contracts/timestamp.js','fog/config/workers.example.json','serverless/consumer/certs','fog/package.json','fog/src/contracts/event.js','fog/src/contracts/ingestion.js','fog/src/contracts/device-policy.js','fog/src/contracts/physical.js']
for (const file of files) { mkdirSync(join(stage,file,'..'),{recursive:true});cpSync(join(root,file),join(stage,file),{recursive:true}) }
execFileSync('npm',['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund'],{cwd:join(stage,'serverless/consumer'),stdio:'inherit'})
execFileSync('python3',['-c',`import pathlib,zipfile
root=pathlib.Path(${JSON.stringify(stage)})
with zipfile.ZipFile(${JSON.stringify(join(build,'consumer.zip'))},'w',compression=zipfile.ZIP_DEFLATED) as z:
 for p in sorted(root.rglob('*')):
  if p.is_file():
   i=zipfile.ZipInfo(p.relative_to(root).as_posix(),(2020,1,1,0,0,0));i.external_attr=0o100644<<16;i.compress_type=zipfile.ZIP_DEFLATED;z.writestr(i,p.read_bytes())`],{stdio:'inherit'})
console.log('Created serverless/build/consumer.zip from allowlisted code and locked dependencies')
