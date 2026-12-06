# Backend EC2 — Etapa 2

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
