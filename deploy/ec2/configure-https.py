#!/usr/bin/env python3
"""Deploy Nginx, audit public readiness, issue IP certificate and install renewal timer."""
import hashlib
from pathlib import Path
import shlex
import tarfile
import tempfile
from deploy import ROOT, aws, outputs, run_remote


def main():
    out = outputs()
    names = ('nginx.conf', 'nginx-routes.conf', 'nginx-proxy-api.conf',
             'nginx-http.conf.template', 'nginx-https.conf.template',
             'hr-project-certbot.service', 'hr-project-certbot.timer',
             'install-https.sh', 'audit-public.mjs')
    with tempfile.TemporaryDirectory(prefix='hr-proxy-') as temp:
        artifact = Path(temp) / 'proxy.tar.gz'
        with tarfile.open(artifact, 'w:gz') as archive:
            for name in names:
                file = ROOT / 'deploy/ec2' / name
                archive.add(file, arcname='deploy/ec2/' + name, recursive=False)
        digest = hashlib.sha256(artifact.read_bytes()).hexdigest()
        uri = 's3://' + out['artifacts_bucket'] + '/frontend/proxy-' + digest + '.tar.gz'
        aws('s3', 'cp', str(artifact), uri, '--sse', 'AES256', '--only-show-errors')
        release = '/opt/hr-project/proxy-releases/' + digest
        run_remote(out['app_instance_id'], ['\n'.join([
            'set -eu', 'work=$(mktemp -d)', "trap 'rm -rf \"$work\"' EXIT",
            'aws s3 cp ' + shlex.quote(uri) + ' "$work/proxy.tar.gz" --region us-east-1 --only-show-errors',
            'echo ' + shlex.quote(digest + '  ') + '"$work/proxy.tar.gz" | sha256sum -c -',
            'mkdir -p ' + shlex.quote(release),
            'tar --no-same-owner -xzf "$work/proxy.tar.gz" -C ' + shlex.quote(release),
            'bash ' + shlex.quote(release + '/deploy/ec2/install-https.sh') + ' ' +
            shlex.quote(release) + ' ' + shlex.quote(out['app_elastic_ip'])
        ])], timeout=1800)
        print('Public URL: ' + out['app_public_url'])


if __name__ == '__main__':
    main()
