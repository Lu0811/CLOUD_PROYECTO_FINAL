# Aplicación EC2

## Etapa 3 — frontend y HTTPS

Aplicación: **https://52.201.26.26**, en la EC2 existente `i-0f32b2fd9b6685fe7`.
No requiere ejecutar Next.js/Express locales ni abrir un túnel para usuarios.

### Desplegar y actualizar

```bash
terraform -chdir=infrastructure/terraform init
terraform -chdir=infrastructure/terraform plan -out=frontend.tfplan
# Auditar: sin eliminaciones/reemplazos, cambios justificados, incremento <= USD 5/mes.
terraform -chdir=infrastructure/terraform apply frontend.tfplan
python3 deploy/ec2/deploy-frontend.py
# En una instalación original de Etapa 2, actualizar una vez el loader CORS:
python3 deploy/ec2/deploy.py
python3 deploy/ec2/configure-https.py
```

Actualizaciones posteriores del frontend: **solo** `deploy-frontend.py`.
Empaqueta una lista explícita de fuentes frontend y archivos de compilación;
excluye backend, `.env`, State, dependencias y builds de macOS. S3 privado y SSM
transfieren el paquete con verificación SHA-256. `npm ci --include=dev`,
`npm run build` y `npm prune --omit=dev` se ejecutan en EC2 Linux ARM64.
Se conserva `server.mjs`: no usar `standalone` ni `npm run dev` en producción.

La compilación usa heap máximo 1 GiB y swap temporal de 2 GiB sobre el EBS
cifrado, modo 0600, eliminado al terminar. La instancia sigue siendo `t4g.small`.
El cambio de release usa un symlink atómico, valida HTTP y restaura la release y
unidad anteriores si falla el arranque. Los fallos durante instalación/build
ocurren antes del cambio de release. No reinicia Express durante entregas frontend.
Conservar releases anteriores para rollback; no eliminarlas mientras se necesiten.

### Administración y rollback manual

```bash
INSTANCE_ID=$(terraform -chdir=infrastructure/terraform output -raw app_instance_id)
aws ssm start-session --region us-east-1 --target "$INSTANCE_ID"
# Dentro de EC2:
sudo systemctl status hr-project-frontend hr-project-backend nginx
sudo systemctl restart hr-project-frontend
sudo journalctl -u hr-project-frontend -n 40 --no-pager
readlink -f /opt/hr-project/frontend-current
ls /opt/hr-project/frontend-releases/
# Para volver a una release anterior validada, sustituir <sha256>:
sudo ln -sfn /opt/hr-project/frontend-releases/<sha256> /opt/hr-project/frontend-current.next
sudo mv -Tf /opt/hr-project/frontend-current.next /opt/hr-project/frontend-current
sudo systemctl restart hr-project-frontend
```

Frontend: `hr-frontend`, loopback 3000; backend: `hr-project`, loopback 3001.
Ambos servicios están habilitados al arrancar. Nginx dirige API directamente a
Express y las demás rutas a Next.js. El navegador usa `/api` relativo; no hay
mixed content ni dependencia de la IP pública para la comunicación interna.
Los logs de acceso omiten query strings, cuerpos, tokens y referers.

### Certificado IP y renovación

Certbot **5.10.0** en un venv Python 3.11 emite con `webroot`, `--ip-address` y
`--preferred-profile shortlived`. No se compra dominio. Las claves permanecen en
`/etc/letsencrypt`, fuera de Git, artefactos y Terraform State. No se establece
correo ACME; vigilar el timer y sus logs. HTTP público solo sirve el challenge
ACME y redirige con 308; no sirve la aplicación en texto plano.

Certificado inicial: Let's Encrypt YE2, SAN IP `52.201.26.26`, válido hasta el
**12 de diciembre de 2026 a las 11:22:37 (Lima)**. Vigencia total: 160 horas.
El timer `hr-project-certbot.timer` comprueba renovación cada seis horas, con
hasta 15 minutos de variación y recuperación tras apagados. El deploy hook
valida Nginx y lo recarga sin reiniciar los servicios de aplicación.

```bash
# Dentro de EC2:
sudo systemctl list-timers hr-project-certbot.timer
sudo systemctl start hr-project-certbot.service
sudo journalctl -u hr-project-certbot.service -n 30 --no-pager
sudo /opt/hr-project-certbot/bin/certbot renew --cert-name hr-project-ip \
  --dry-run --run-deploy-hooks --no-random-sleep-on-renew
```

Se verificaron emisión de producción, confianza desde curl externo, SAN IP,
redirección 308 y renovación simulada con deploy hook. El certificado se renueva
sobre la IP estable; no desasociar ni liberar la Elastic IP durante su uso.
Fuentes: [Let's Encrypt / Certbot](https://letsencrypt.org/2026/03/11/shorter-certs-certbot),
[vigencia IP](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability).

### Costo y verificación

Apply: **4 adiciones y 2 actualizaciones**, sin eliminaciones/reemplazos; los 29
recursos originales permanecen. Total: 33 recursos administrados (más data sources).
Una sola IPv4 pública confirmada. La Elastic IP sustituye la dinámica: ambas se
facturan al mismo precio de USD 0,005/h, por lo que el incremento base es **USD 0/mes**.
S3/tráfico adicional se factura por uso; artefactos caducan a los 30 días. No se
amplió EC2 ni EBS y no se crearon otros servicios. [AWS IPv4](https://aws.amazon.com/vpc/pricing/),
[sustitución de IPv4](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html).

```bash
# Desde un cliente externo; con procesos locales y túnel detenidos:
SMOKE_BASE_URL=https://52.201.26.26 node deploy/ec2/smoke-test.mjs
```

El test exige que la URL coincida con el output Terraform, usa las credenciales
ficticias de validación existentes del `.env` ignorado y nunca imprime tokens.
Comprueba página de producción y assets, login/JWT, permisos, dos trabajadores
ficticios, asistencia manual, liquidación preliminar y persistencia tras reiniciar
ambos servicios. Retira solo sus fixtures y conserva la auditoría; no confirma
pagos, ejecuta migraciones ni resetea RDS.

Los 29 unit tests aislados continúan pasando. La auditoría previa a publicar no
encontró contraseñas activas conocidas de ejemplo ni hashes inválidos; las rutas
administrativas exigen autenticación y rol. `.env` y `.git` devuelven 404.
El controlador de navegador de esta sesión estaba indisponible: no se atribuye
una prueba visual automatizada que no se pudo ejecutar.

Consumo tras pruebas: 311 MiB usados / 1840 MiB totales, 1352 MiB disponibles;
frontend ~40 MiB y backend ~31 MiB según systemd; disco 3,1/20 GiB, swap 0.
Sin errores de aplicación en journald. La migración 009 y Fog permanecen intactos.

## Backend y acceso de diagnóstico — Etapa 2 (conservados)

Ejecutar desde la raíz del repositorio. Requiere AWS CLI autenticada, Terraform,
Node.js local, Python 3 y Session Manager plugin. Región `us-east-1`.

## Crear infraestructura

```bash
terraform -chdir=infrastructure/terraform init
terraform -chdir=infrastructure/terraform fmt -check
terraform -chdir=infrastructure/terraform validate
terraform -chdir=infrastructure/terraform plan -out=backend-ec2.tfplan
# Auditar: los 13 recursos originales deben permanecer sin cambios destructivos.
terraform -chdir=infrastructure/terraform apply backend-ec2.tfplan
```

El State local y `terraform.tfvars` permanecen ignorados. La AMI oficial ARM64 se
resuelve desde SSM; `ignore_changes = [ami]` evita reemplazos por nuevas AMI.
Las actualizaciones de SO y AMI se planifican deliberadamente. Cambiar bootstrap
no reprovisiona una instancia existente; ejecutar el script mediante SSM si procede.

## Secreto y primera entrega

`backend/.env` local debe contener el `DATABASE_URL` existente de `rrhh_app`, con
hostname real RDS y `?ssl=true`. El inicializador genera un JWT cloud independiente,
verifica el endpoint contra Terraform y se niega a sobrescribir un secreto inicializado.
No copia el `.env` a EC2. La carga inicial usa un archivo temporal local 0600
en un directorio privado, eliminado al finalizar. Ningún valor sensible se pasa
en argumentos, logs o State.

```bash
node deploy/ec2/seed-secret.mjs
python3 deploy/ec2/deploy.py
```

El paquete contiene solo fuentes backend, manifiestos npm y configuración de
servicio/proxy. Se transfiere por S3 privado con SSE-S3 y política que exige TLS;
EC2 verifica SHA-256 e instala `npm ci --omit=dev` en ARM64 Linux. Los artefactos
expiran a los 30 días. Las releases locales permanecen disponibles para rollback;
retirar manualmente las antiguas cuando ya no sean necesarias.

## Acceso desde MacBook

Instalar el plugin oficial siguiendo
[las instrucciones AWS para macOS](https://docs.aws.amazon.com/systems-manager/latest/userguide/install-plugin-macos-overview.html).
En esta ejecución también se dispone temporalmente de
`/private/tmp/hr-session-manager/bin/session-manager-plugin`.

```bash
# Solo si se usa la instalación temporal de esta sesión:
export PATH="/private/tmp/hr-session-manager/bin:$PATH"
INSTANCE_ID=$(terraform -chdir=infrastructure/terraform output -raw app_instance_id)
aws ssm start-session --region us-east-1 --target "$INSTANCE_ID" \
  --document-name AWS-StartPortForwardingSession \
  --parameters '{"portNumber":["8080"],"localPortNumber":["8080"]}'
```

En otra terminal:

```bash
curl --fail http://127.0.0.1:8080/api/health
BACKEND_URL=http://127.0.0.1:8080 npm run dev -- --hostname 127.0.0.1
```

Abrir `http://localhost:3000`. Mantener `NEXT_PUBLIC_API_URL=/api` y no establecer
`DEPLOY_MODE=cloud` en Next.js local: sus rewrites deben seguir activos. HTTP está
limitado a loopback en ambos extremos del túnel TLS SSM. No abrir 22/80/3000/3001/8080.
El frontend local puede funcionar sin ningún proceso Express en el MacBook.

## Actualizar, administrar y reiniciar

```bash
python3 deploy/ec2/deploy.py
aws ssm start-session --region us-east-1 --target "$INSTANCE_ID"
# Dentro de EC2:
sudo systemctl status hr-project-backend nginx
sudo systemctl restart hr-project-backend
sudo journalctl -u hr-project-backend -n 40 --no-pager
```

El servicio se inicia con el sistema, usa `hr-project` sin privilegios, se reinicia
ante fallos y descarga el secreto en memoria al arrancar. Configuración no sensible
en `/etc/hr-project/runtime.env` (root:hr-project 0640). La CA oficial regional RDS
está en `/opt/hr-project/certs/rds-bundle.pem`. El pool tiene 5 conexiones y se exige
`ssl=true`, CA y hostname válidos. La sincronización biométrica automática está
desactivada con `DEPLOY_MODE=cloud`. No se ejecutan migraciones en el despliegue.

Para rotar el secreto usar Secrets Manager por un canal seguro y reiniciar el
servicio. Nunca pegar secretos en comandos SSM ni argumentos de shell.

## Costos y observabilidad

Estimación para 730 h/mes en us-east-1, sin descuentos, impuestos ni tráfico extra:

| Concepto | USD/mes |
|---|---:|
| t4g.small Linux (0,0168/h; AWS Pricing API) | 12,264 |
| gp3 20 GiB (0,08/GiB-mes) | 1,60 |
| IPv4 pública (0,005/h) | 3,65 |
| Un secreto (0,40/mes) | 0,40 |
| Base | **17,914** |

S3 y consultas del secreto añaden centavos según uso. Presupuestar **USD 18/mes**
para uso dev ligero; por debajo de USD 25. Créditos CPU `standard` evita recargos
por CPU ilimitada, a cambio de limitar ráfagas prolongadas. No se incluyen RDS ya
existente ni transferencia extraordinaria. Compartir AZ con RDS evita transferencia
inter-AZ cuando RDS está en la misma AZ; comprobarla si se modifica su ubicación.

Fuentes oficiales: [EBS](https://aws.amazon.com/ebs/pricing/),
[IPv4](https://aws.amazon.com/vpc/pricing/),
[Secrets Manager](https://aws.amazon.com/secrets-manager/pricing/),
[S3](https://aws.amazon.com/s3/pricing/). El precio EC2 se verificó con
`aws pricing get-products` para t4g.small, Linux, Shared, us-east-1.

Usar journald, métricas estándar EC2/EBS y eventos de administración CloudTrail.
Para auditoría adicional se recomienda habilitar registros de acceso S3, eventos
de datos CloudTrail y métricas/alarmas CloudWatch, presupuestando sus costos antes
de activarlos. Los túneles de port forwarding no registran su contenido en SSM.
No se habilita logging de cuerpos HTTP ni tokens.

## Validación ejecutada — 5 de diciembre de 2026 (Lima)

- Apply: 16 adiciones, cero cambios y cero eliminaciones; 13 recursos originales intactos.
- EC2 running, SSM online, ARM64, Node.js v24.23.0, IMDSv2 obligatorio.
- systemd y Nginx activos y habilitados; listeners de aplicación solo en loopback.
- Conexión real desde EC2 como `rrhh_app@%`: `TLS_AES_256_GCM_SHA384`,
  `require_secure_transport=ON`, CA oficial y verificación de hostname.
- Health desde túnel y rewrite Next.js local, login real, JWT inválido rechazado,
  RRHH bloqueado en endpoint exclusivo de administrador.
- Dos trabajadores ficticios (sueldo fijo y por horas), consulta individual,
  asistencia manual de 480 minutos y previsualización de liquidación.
- Trabajador, asistencia y sesión JWT persistieron tras reiniciar Express.
- Fixtures retiradas exclusivamente por sus IDs; se conserva la auditoría.
- Sin proceso Express local en el puerto 3001; Next.js consumió la API de EC2.
- 29 pruebas unitarias aisladas pasan. Un intento adicional de prueba de
  integración no pudo conectar al MySQL local; no se ejecutó contra RDS.
- La migración 009 y el agente Fog no fueron modificados ni ejecutados.

Repetir el smoke test solo deliberadamente, con el túnel y Next.js abiertos y
credenciales ficticias de validación en las variables locales
`STAGE1_ADMIN_USERNAME` y `STAGE1_ADMIN_PASSWORD` de `backend/.env`:

```bash
node deploy/ec2/smoke-test.mjs
```

Esta prueba crea fixtures identificadas y las retira por API; no resetea la base
ni confirma pagos. No ejecutar `npm test` ni helpers de integración contra RDS.
