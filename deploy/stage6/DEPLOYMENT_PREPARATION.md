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

## Parámetros HTTPS preparados en Stage 6.3

`containers-https.tf` permite indicar `containers_domain` (FQDN confirmado) y
`containers_zone_id` (zona pública existente); alternativamente,
`containers_create_zone=true` y `containers_zone_name` crean la zona mediante
Terraform. El dominio debe estar registrado y bajo control del equipo. Si su DNS
está en otro proveedor, delegar una zona/subzona a los NS de Route 53. No se compra
ni registra un dominio automáticamente. Considerar renovación y costos de dominio
más hosted zone. El certificado ACM se solicita en la región del ALB, se valida con
CNAME DNS y habilita el listener solo tras validación. El alias A apunta al ALB.
Sin dominio ni certificado todos estos recursos permanecen desactivados; ECS sigue
bloqueado. Un ARN existente válido también sigue siendo admitido.

Las referencias reales publicadas están en `containers-images.tfvars.json` y se
cargan explícitamente con `-var-file=../../deploy/stage6/containers-images.tfvars.json`
desde infrastructure/terraform. Seleccionan manifests ejecutables ARM64, no el
manifest de attestations de BuildKit. Los índices/tag y escaneos se registran en
STAGE63_CHECKPOINT.json. Ambos escaneos básicos completaron con 5 HIGH, 8 MEDIUM,
5 LOW; revisar/remediar los HIGH antes de activar. Cualquier nueva publicación
requiere otra autorización y un tag distinto por inmutabilidad.

## Decisión vigente: HTTPS sin dominio propio

`containers_cloudfront=true` es ahora el modo predeterminado. No requiere adquirir
un dominio: CloudFront asignará cloudfront.net y usará su certificado administrado.
La URL real aparecerá en containers_cloudfront_url tras un apply autorizado.
No es un requisito usar Route 53/ACM para este modo; la alternativa anterior se
conserva seleccionando containers_cloudfront=false y aportando dominio/certificado.

CloudFront → VPC Origin → ALB interno en las dos subnets fog_private existentes.
No cambia las subnets ni recursos Fog. El IGW existente satisface el prerrequisito
VPC, pero el tráfico de origen no usa Internet. SG del ALB admite HTTP solo desde
la prefix list administrada de CloudFront (peso 55 dentro de cuota estándar 60).
La ruta privada evita el acceso público directo y no requiere header secreto.
VPC Origin crea ENI/SG/rol service-linked administrados por AWS como dependencias
del recurso Terraform; no se crean manualmente ni se modifica su SG reservado.
Verificar permisos service-linked, espacio IPv4 y cuotas antes de apply.

TLS termina en CloudFront: el salto privado CloudFront→ALB es HTTP, no TLS de
extremo a extremo. Esta limitación requiere conformidad antes de producción;
si se exige TLS también al origen, deberá disponerse de hostname/certificado
válido para ALB. No usar certificado ficticio/autofirmado para eludirlo.

CachingDisabled en toda la distribución, sin caché de errores; se reenvían todos
los headers del viewer (incluidos Host/Authorization), cookies y query strings.
Se permiten los siete métodos HTTP y HTTP del viewer redirige a HTTPS. No hay
cache separado para APIs ni sesiones. CloudFront genera CloudFront-Forwarded-Proto;
Express y server.mjs lo normalizan a HTTPS únicamente desde ingress confiable.
TRUST_PROXY/WEB_TRUST_PROXY incluyen subnets privadas ALB y públicas de tareas;
los SG limitan los emisores reales. Health checks HTTP siguen siendo HTTP.
FRONTEND_URL y BACKEND_URL usan la URL real de CloudFront; /api va al backend.

prepare crea la distribución sin tareas (503 hasta activación). active requiere
imágenes realmente corregidas/publicadas, revisión de riesgos residuales, migración
014, secretos y verificación RDS TLS; no exige dominio propio en modo CloudFront.
No usar los digests ECR anteriores como si incluyeran las correcciones locales.
La protección de caché y forwarding se comprobó en Terraform; no se ejecutaron
pruebas cloud mientras no exista despliegue autorizado. VPC origins no soporta
gRPC ni triggers origin request/response de Lambda@Edge; esta app no los utiliza.

Costos CloudFront Pay-as-you-go, PriceClass_100: US/Europa (mayor latencia posible
desde Perú), sin mínimo mensual; no se contrata plan de tarifa plana. Escenario
10 GB salida, 100000 solicitudes HTTPS y 1 GB hacia origen: USD 0.97 antes de
franquicias (0.085/GB salida + 0.01/10000 HTTPS + 0.02/GB hacia origen).
La tarifa publicada incluye 1 TB/10 millones solicitudes mensuales por cuenta;
sujeto a consumo agregado, salida/solicitudes del escenario pueden costar cero,
quedando transferencia de cuerpos hacia origen. VPC origin no añade cargo de
ENI privada; se conservan ALB/LCU y las dos IPv4 de tareas, se evitan las dos IPv4
públicas del ALB (USD 7.30/730h). No se añaden NAT/endpoints de pago.
Fuentes: https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/
y https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-vpc-origins.html
