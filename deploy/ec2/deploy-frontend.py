#!/usr/bin/env python3
"""Frontend-only allowlist -> private S3 -> ARM64 build/deploy via SSM."""
import hashlib
from pathlib import Path
import shlex
import tarfile
import tempfile
from deploy import ROOT, aws, outputs, run_remote


def main():
    out = outputs()
    with tempfile.TemporaryDirectory(prefix='hr-frontend-') as temp:
        artifact = Path(temp) / 'frontend.tar.gz'
        files = [ROOT / name for name in ('package.json', 'package-lock.json', 'next.config.mjs',
                 'server.mjs', 'tsconfig.json', 'postcss.config.mjs', 'next-env.d.ts')]
        for directory in ('app', 'components', 'hooks', 'lib', 'services', 'utils', 'public'):
            files += sorted(file for file in (ROOT / directory).rglob('*') if file.is_file())
        files += [ROOT / 'deploy/ec2' / name for name in ('install-frontend.sh', 'hr-project-frontend.service')]
        with tarfile.open(artifact, 'w:gz') as archive:
            for file in files:
                if file.is_symlink() or file.name.startswith('.env'):
                    raise SystemExit('Unsafe frontend artifact input.')
                archive.add(file, arcname=str(file.relative_to(ROOT)), recursive=False)
        digest = hashlib.sha256(artifact.read_bytes()).hexdigest()
        uri = 's3://' + out['artifacts_bucket'] + '/frontend/' + digest + '.tar.gz'
        aws('s3', 'cp', str(artifact), uri, '--sse', 'AES256', '--only-show-errors')
        release = '/opt/hr-project/frontend-releases/' + digest
        command = '\n'.join([
            'set -eu', 'work=$(mktemp -d)', "trap 'rm -rf \"$work\"' EXIT",
            'aws s3 cp ' + shlex.quote(uri) + ' "$work/frontend.tar.gz" --region us-east-1 --only-show-errors',
            'echo ' + shlex.quote(digest + '  ') + '"$work/frontend.tar.gz" | sha256sum -c -',
            'mkdir -p ' + shlex.quote(release),
            'tar --no-same-owner -xzf "$work/frontend.tar.gz" -C ' + shlex.quote(release),
            'bash ' + shlex.quote(release + '/deploy/ec2/install-frontend.sh') + ' ' + shlex.quote(release)
        ])
        run_remote(out['app_instance_id'], [command], timeout=1800)
        print('Frontend release: ' + digest)


if __name__ == '__main__':
    main()
