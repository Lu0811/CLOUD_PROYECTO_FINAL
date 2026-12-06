#!/usr/bin/env python3
"""Allowlisted release packaging, private S3 transfer, deployment through SSM."""
import hashlib
import json
from pathlib import Path
import shlex
import subprocess
import tarfile
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]


def aws(*args):
    return subprocess.check_output(['aws', '--region', 'us-east-1', *args], text=True)


def outputs():
    result = json.loads(subprocess.check_output(
        ['terraform', '-chdir=' + str(ROOT / 'infrastructure/terraform'), 'output', '-json'], text=True))
    return {key: value['value'] for key, value in result.items()}


def run_remote(instance, commands, timeout=600):
    command_id = json.loads(aws('ssm', 'send-command', '--instance-ids', instance,
        '--document-name', 'AWS-RunShellScript', '--parameters', json.dumps({'commands': commands, 'executionTimeout': [str(timeout)]}),
        '--timeout-seconds', str(min(timeout, 2592000)), '--output', 'json'))['Command']['CommandId']
    for _ in range(timeout // 3 + 10):
        time.sleep(3)
        try:
            result = json.loads(aws('ssm', 'get-command-invocation', '--command-id', command_id,
                                   '--instance-id', instance, '--output', 'json'))
        except subprocess.CalledProcessError:
            continue
        if result['Status'] in ('Pending', 'InProgress', 'Delayed'):
            continue
        print(result.get('StandardOutputContent', ''))
        print(result.get('StandardErrorContent', ''))
        if result['Status'] != 'Success':
            raise SystemExit('SSM deployment failed: ' + result['Status'])
        return
    raise SystemExit('SSM deployment timed out; inspect the command before retrying.')


def main():
    out = outputs()
    with tempfile.TemporaryDirectory(prefix='hr-release-') as temp:
        artifact = Path(temp) / 'backend.tar.gz'
        with tarfile.open(artifact, 'w:gz') as archive:
            # Explicit allowlist: excludes .env, tests, migrations, node_modules, state and plans.
            files = [ROOT / 'backend/package.json', ROOT / 'backend/package-lock.json']
            files += sorted((ROOT / 'backend/src').rglob('*.js'))
            # Pure, shared Fog contract dependencies only; never include local node data/config.
            files += [ROOT / 'fog/package.json', ROOT / 'fog/src/contracts/event.js',
                      ROOT / 'fog/src/contracts/ingestion.js']
            files += [ROOT / 'deploy/ec2' / name for name in
                      ('start-backend.mjs', 'nginx-stage2.conf', 'hr-project-backend.service', 'install-release.sh')]
            for file in files:
                if file.is_symlink():
                    raise SystemExit('Symlinks are forbidden in release inputs.')
                archive.add(file, arcname=str(file.relative_to(ROOT)), recursive=False)
        digest = hashlib.sha256(artifact.read_bytes()).hexdigest()
        uri = 's3://' + out['artifacts_bucket'] + '/backend/' + digest + '.tar.gz'
        aws('s3', 'cp', str(artifact), uri, '--sse', 'AES256', '--only-show-errors')
        release = '/opt/hr-project/releases/' + digest
        command = '\n'.join([
            'set -eu', 'cloud-init status --wait >/dev/null',
            'work=$(mktemp -d)', "trap 'rm -rf \"$work\"' EXIT",
            'aws s3 cp ' + shlex.quote(uri) + ' "$work/backend.tar.gz" --region us-east-1 --only-show-errors',
            'echo ' + shlex.quote(digest + '  ') + '"$work/backend.tar.gz" | sha256sum -c -',
            'mkdir -p ' + shlex.quote(release),
            'tar --no-same-owner -xzf "$work/backend.tar.gz" -C ' + shlex.quote(release),
            'bash ' + shlex.quote(release + '/deploy/ec2/install-release.sh') + ' ' +
            ' '.join(shlex.quote(v) for v in (release, 'us-east-1', out['backend_secret_arn'], out['rds_address']))
        ])
        run_remote(out['app_instance_id'], [command])
        print('Deployed release ' + digest)


if __name__ == '__main__':
    main()
