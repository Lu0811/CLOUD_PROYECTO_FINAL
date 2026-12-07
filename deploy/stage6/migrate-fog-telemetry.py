"""Authorized local migration only; external volumes and original stopped containers retained."""
import json,subprocess,pathlib
nodes=['arequipa','lima','cusco']; origin='https://d2xle6jvstp7mp.cloudfront.net/api/fog/v1/heartbeat'
def docker(*args):return subprocess.check_output(['docker',*args],text=True)
config={'name':'hr-fog-cloud','services':{},'volumes':{}}
evidence={}
probe="import {DatabaseSync} from 'node:sqlite';import {createHash} from 'node:crypto';const db=new DatabaseSync(process.env.FOG_DB_PATH);const rows=db.prepare('SELECT event_id FROM events ORDER BY event_id').all();console.log(JSON.stringify({count:rows.length,idsHash:createHash('sha256').update(JSON.stringify(rows)).digest('hex')}));db.close()"
for node in nodes:
 name='hr-fog-cloud-'+node
 if subprocess.run(['docker','inspect',name+'-rollback-stage64'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0: raise RuntimeError('Migration already performed; use verification or rollback, do not recreate again')
 old=json.loads(docker('inspect',name))[0]
 env=dict(x.split('=',1) for x in old['Config']['Env'] if x.startswith('FOG_'))
 assert not env.get('FOG_SYNC_TOKEN'),'Use mounted credentials; do not serialize tokens'
 env['FOG_TELEMETRY_URL']=origin
 mounts=[]
 for mount in old['Mounts']:
  if mount['Type']=='volume':
   config['volumes'][node]={'external':True,'name':mount['Name']};mounts.append(node+':'+mount['Destination'])
  else:
   source=mount['Source'].removeprefix('/host_mnt'); mounts.append(source+':'+mount['Destination']+':ro')
 evidence[node]={'before':json.loads(docker('exec',name,'node','--input-type=module','-e',probe)),'volume':next(m['Name'] for m in old['Mounts'] if m['Type']=='volume')}
 config['services'][node]={'image':old['Config']['Image'],'container_name':name,'command':old['Config']['Cmd'],'environment':env,'volumes':mounts,'network_mode':'bridge','init':True,'restart':'unless-stopped','read_only':True,'cap_drop':['ALL'],'security_opt':['no-new-privileges:true'],'tmpfs':['/tmp:rw,nosuid,nodev,size=16m'],'mem_limit':'256m','cpus':1,'pids_limit':128}
path=pathlib.Path('fog/compose.cloud-stage64.json');path.write_text(json.dumps(config,indent=2)+'\n')
for node in nodes:
 name='hr-fog-cloud-'+node;subprocess.run(['docker','stop',name],check=True,stdout=subprocess.DEVNULL);subprocess.run(['docker','rename',name,name+'-rollback-stage64'],check=True)
subprocess.run(['docker','compose','-f',str(path),'up','-d'],check=True)
for node in nodes:
 after=json.loads(docker('exec','hr-fog-cloud-'+node,'node','--input-type=module','-e',probe));evidence[node]['after']=after;assert after==evidence[node]['before'],'Existing event IDs changed'
pathlib.Path('deploy/stage6/STAGE64_FOG_MIGRATION.json').write_text(json.dumps(evidence,indent=2)+'\n');print('Migrated telemetry; identical event IDs in preserved external volumes; original containers retained stopped for rollback')
