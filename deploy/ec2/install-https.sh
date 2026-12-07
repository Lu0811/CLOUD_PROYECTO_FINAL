#!/bin/bash
set -euo pipefail
source_dir=$1
public_ip=$2
[[ "$source_dir" =~ ^/opt/hr-project/proxy-releases/[a-f0-9]{64}$ ]]
[[ "$public_ip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]
exec 9>/run/lock/hr-project-proxy-deploy.lock
flock -n 9
# Audit before the application becomes public. Only aggregate results are logged.
set -a; . /etc/hr-project/runtime.env; set +a
runuser --preserve-environment -u hr-project -- node-24 "$source_dir/deploy/ec2/audit-public.mjs"
curl --fail --silent http://127.0.0.1:3000/ >/dev/null
install -d -m 0755 /etc/nginx/hr-project/sites /var/www/hr-acme/.well-known/acme-challenge
backup=$(mktemp -d)
cp -a /etc/nginx/. "$backup/"
rollback_proxy() {
  rm -f /etc/nginx/hr-project/sites/https.conf
  cp -a "$backup/." /etc/nginx/
  nginx -t && systemctl reload nginx
}
trap 'rm -rf "$backup"' EXIT
install -m 0644 "$source_dir/deploy/ec2/nginx.conf" /etc/nginx/nginx.conf
install -m 0644 "$source_dir/deploy/ec2/nginx-routes.conf" /etc/nginx/hr-project/routes.conf
install -m 0644 "$source_dir/deploy/ec2/nginx-proxy-api.conf" /etc/nginx/hr-project/proxy-api.conf
sed "s/__PUBLIC_IP__/$public_ip/g" "$source_dir/deploy/ec2/nginx-http.conf.template" > /etc/nginx/hr-project/sites/http.conf
if ! nginx -t; then rollback_proxy; exit 1; fi
systemctl reload nginx
# Certbot 5.4+ supports webroot IP certificates; pin the verified version.
dnf install -y python3.11 python3.11-pip
if [[ ! -x /opt/hr-project-certbot/bin/certbot ]]; then
  python3.11 -m venv /opt/hr-project-certbot
fi
/opt/hr-project-certbot/bin/python -m pip install --disable-pip-version-check 'certbot==5.10.0'
/opt/hr-project-certbot/bin/certbot --version
install -d -m 0755 /etc/letsencrypt/renewal-hooks/deploy
cat > /etc/letsencrypt/renewal-hooks/deploy/hr-project-nginx <<'HOOK'
#!/bin/bash
set -euo pipefail
/usr/sbin/nginx -t
/usr/bin/systemctl reload nginx
HOOK
chmod 0750 /etc/letsencrypt/renewal-hooks/deploy/hr-project-nginx
if [[ ! -f /etc/letsencrypt/live/hr-project-ip/fullchain.pem ]]; then
  /opt/hr-project-certbot/bin/certbot certonly --dry-run --non-interactive --agree-tos \
    --register-unsafely-without-email --preferred-profile shortlived \
    --webroot --webroot-path /var/www/hr-acme --ip-address "$public_ip" --cert-name hr-project-ip
  /opt/hr-project-certbot/bin/certbot certonly --non-interactive --agree-tos \
    --register-unsafely-without-email --preferred-profile shortlived \
    --webroot --webroot-path /var/www/hr-acme --ip-address "$public_ip" --cert-name hr-project-ip
fi
sed "s/__PUBLIC_IP__/$public_ip/g" "$source_dir/deploy/ec2/nginx-https.conf.template" > /etc/nginx/hr-project/sites/https.conf
if ! nginx -t; then rollback_proxy; exit 1; fi
systemctl reload nginx
# Preserve local diagnostics and allow the public same-origin frontend explicitly.
old_origin=$(sed -n 's/^FRONTEND_URL=//p' /etc/hr-project/runtime.env)
sed -i '/^FRONTEND_URL=/d' /etc/hr-project/runtime.env
printf 'FRONTEND_URL=https://%s,http://localhost:3000,http://127.0.0.1:3000\n' "$public_ip" >> /etc/hr-project/runtime.env
if ! systemctl is-active --quiet hr-project-backend; then
  echo 'Backend is inactive; inspect its service before publishing.' >&2
  exit 1
fi
# A single backend restart is needed only if its allowed origins change.
if [[ "$old_origin" != "https://$public_ip,http://localhost:3000,http://127.0.0.1:3000" ]]; then
  systemctl restart hr-project-backend
fi
# An existing Stage 2 loader must be updated once via deploy.py to honor this value.
install -m 0644 "$source_dir/deploy/ec2/hr-project-certbot.service" /etc/systemd/system/hr-project-certbot.service
install -m 0644 "$source_dir/deploy/ec2/hr-project-certbot.timer" /etc/systemd/system/hr-project-certbot.timer
systemctl daemon-reload
systemctl enable --now hr-project-certbot.timer
/opt/hr-project-certbot/bin/certbot renew --cert-name hr-project-ip --dry-run --run-deploy-hooks --no-random-sleep-on-renew
systemctl start hr-project-certbot.service
openssl x509 -in /etc/letsencrypt/live/hr-project-ip/fullchain.pem -noout -issuer -dates -ext subjectAltName
systemctl is-active hr-project-frontend hr-project-backend nginx hr-project-certbot.timer
