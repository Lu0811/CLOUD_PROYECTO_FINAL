# Stage 6.2 — Preparación de despliegue

No se ejecutó apply, publicación de imágenes, migración SQL ni modificación de AWS.
ADMS queda excluido. EC2 y el pipeline Fog/Serverless se conservan.

## Arquitectura preparada

ALB HTTPS → `/api` y `/api/*` a backend:3001; resto a frontend:3000.
Target groups IP, health frontend `/healthz`, backend `/api/ready`.
Frontend conserva server.mjs: su proxy runtime apunta al origen HTTPS del ALB,
que envía `/api` al backend. No requiere descubrir IPs efímeras de tareas.

Dos servicios ARM64 Fargate, cada uno 256 CPU/512 MiB, una tarea inicialmente,
escalado independiente CPU 60% entre 1 y 2, cooldown salida 60s/entrada 300s.
Circuit breaker con rollback; despliegue mantiene tarea anterior y admite otra.
Una tarea no proporciona alta disponibilidad por servicio. El primer despliegue
no tiene una revisión saludable previa a la que regresar: EC2 sigue siendo rollback.
Logs con retención de 7 días; Container Insights desactivado por costo.

Subnets públicas existentes en dos AZ, public IP por tarea y sin NAT Gateway.
Solo ALB puede entrar a los puertos de servicio; frontend también puede entrar a
backend. Salida HTTPS para ECR/S3/AWS y APIs externas. Backend tiene acceso MySQL
por referencia de SG, a través de la red VPC, manteniendo la configuración actual
RDS sin reemplazarla. No se amplía acceso público a MySQL.

Secrets Manager ya usa DNS privado. Se añade permiso al execution role del backend
en su endpoint policy y acceso desde el SG backend. Los permisos actuales se preservan.
Execution roles separados: ECR propio y logs propios; backend añade lectura de los
secretos necesarios. Task frontend sin permisos; backend solo GetQueueAttributes
sobre las dos colas existentes. No puede publicar eventos ni consumir SQS.

DATABASE_URL/JWT_SECRET reutilizan el secreto backend, sin leer valores en Terraform.
Un nuevo secreto containers-registry contendrá un objeto con el campo STRING
FOG_INGESTION_NODE_AUTH_JSON (JSON serializado del registro existente FOG_NODE_AUTH).
No copiar el array directamente al campo de extracción ECS. Poblarlo por un proceso
separadamente autorizado, sin registrar credenciales ni valores en planes/state.
La CA pública RDS se incluye en la imagen y DB_SSL_CA_PATH apunta a ella; se mantiene
verificación de certificado e identidad. Antes de activar, verificar que DATABASE_URL
use rrhh_app, hostname RDS y ssl=true; verificar privilegios sobre la nueva tabla 014.

## Fases para Stage 6.3, requieren autorización posterior

1. Revisar un nuevo plan con containers_phase=ecr y autorizar apply. Crea únicamente
   dos repositorios ECR inmutables y sus lifecycle policies. Las releases etiquetadas
   se retienen para rollback; solo imágenes sin tag expiran a los 7 días.
2. Construir y publicar ambas imágenes --platform linux/arm64 con tags únicos
   (por ejemplo stage6-<commit>-<build>). Frontend NEXT_PUBLIC_API_URL=/api al build.
   Backend debe incluir la CA añadida en este bloque. Revisar scan y registrar digests
   sha256 reales. Nunca publicar secretos ni usar latest.
3. Resolver dominio propio/control DNS y certificado ACM ISSUED en us-east-1 que cubra
   el hostname. No hay certificados ACM ni zonas Route 53 devueltos por las consultas.
   La URL/IP certificada de EC2 no se asume transferible al ALB. Registrar/crear DNS
   y ACM mediante Terraform cuando se conozca el dominio; no comprar dominio todavía.
4. Plan prepare: crear ALB, roles, SG, cluster, logs y secreto vacío sin tareas.
   Proporcionar containers_certificate_arn cuando esté disponible para listener HTTPS.
   El listener HTTP solo redirige a HTTPS; sin certificado no existe servicio funcional.
   Verificar certificado, resolución DNS al ALB y origen HTTPS antes de activar.
5. Aplicar 014_login_rate_limits.sql por proceso SQL autorizado y confirmar permisos
   de rrhh_app; poblar registro y validar secretos/TLS. No ejecutado en Stage 6.2.
6. Plan active con containers_images={frontend="sha256:...",backend="sha256:..."},
   containers_certificate_arn, containers_origin=https://<hostname> y
   containers_backend_ready=true. Este booleano es una atestación humana; Terraform
   no inspecciona el esquema ni valida que el digest exista. Comprobar ambos antes.
   Revisar plan completo: ningún delete/replace de recursos existentes. Autorizar
   apply por separado. No aplicar el plan hipotético usado en esta revisión.
7. Validar tareas, rutas, JWT, CORS, Dashboard, RDS TLS y continuidad Fog/Serverless.
   Mantener FOG_INGESTION_ENABLED=false. No cambiar tráfico de usuarios ni retirar EC2
   hasta Stage 6.4 y autorización. Guardar revisiones/digests de rollback.

Mantener la fase elegida en un archivo local ignorado después de cada despliegue:
volver de active a prepare/ecr retiraría servicios/infraestructura. Revisar siempre
el plan. No usar -target como procedimiento normal. Los planes contienen datos
operativos del estado y se guardaron solo en /tmp, fuera del repositorio.

## Validaciones y costos

Ver VALIDATION_STAGE62.json y COST_ESTIMATE.json; cálculo reproducible:
`python3 deploy/stage6/calculate-costs.py`.

Tarifas públicas consultadas el 2026-12-06, us-east-1, USD, 730h, On-Demand ARM64.
Fargate CPU/memoria y EC2/RDS instancias obtenidos de AWS Price List API.
Supuestos: ALB 0.1–1 LCU constante, 4 IPv4 nuevas (2 ALB y 2 tareas), ECR 2 GB,
logs 2 GB ingeridos/1 GB almacenado; un secreto adicional. Sin NAT ni endpoints nuevos.
La base conserva EC2/RDS/EBS, dos IPv4 existentes, endpoint Secrets Manager de una AZ,
3 secretos de aplicación más el administrado RDS. Reserva de 5 USD para consumo
variable Stage 5, S3, logs y solicitudes; es una provisión, no consumo medido.
No incluye dominio, impuestos, tráfico inter-AZ/Internet adicional ni picos durante
rolling deploy. El escalado y almacenamiento de releases retenidas pueden aumentar costos.
Cost Explorer del 1 al 6 de diciembre devuelve importes netos casi cero tras ajustes;
no se utiliza ese neto para inferir el costo bruto mensual.

Fuentes:
- https://aws.amazon.com/fargate/pricing/
- https://aws.amazon.com/elasticloadbalancing/pricing/
- https://aws.amazon.com/vpc/pricing/
- https://aws.amazon.com/ecr/pricing/
- https://aws.amazon.com/secrets-manager/pricing/
- https://aws.amazon.com/cloudwatch/pricing/
- https://aws.amazon.com/ebs/pricing/
- https://aws.amazon.com/rds/mysql/pricing/
