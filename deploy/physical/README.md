# Physical Fog Integration — evidencias consolidadas

Resultados históricos del despliegue del 7 de diciembre de 2026 (UTC), consolidados
sin ejecutar nuevas pruebas ni consultar AWS. No representan una lectura actual.
Baseline: v0.2.0, Stages 1–6. No se modificó SNS.

## Evidencias

- [Validación focalizada](VALIDATION_RESULTS.json): 53 casos aprobados, una compilación frontend, paquetes Lambda y revisión Terraform. La emulación HTTP usa AdmsDevice, SQLite/outbox y MySQL desechable con el esquema central; no es hardware real.
- [Lambda/IAM](LAMBDA_DEPLOYMENT_RESULTS.json): apply de 0 altas, 7 actualizaciones y 0 bajas; cuatro funciones Active/Successful, hashes comprobados, permisos y endpoint Secrets Manager verificados.
- [ECS/Fargate](ECS_DEPLOYMENT_RESULTS.json): apply de 2 altas, 2 actualizaciones y 2 bajas exclusivamente por revisiones de task definitions y referencias de servicios. Frontend/backend estables, una tarea ARM64 saludable por servicio y targets ALB healthy, sin errores relevantes de arranque observados.
- [Imágenes](IMAGES.json): referencias ECR completas por digest y etiqueta `physical-fog-303e192-20261207t072751z`. Scans completos: 3 HIGH, 6 MEDIUM y 5 LOW por imagen, mismos conteos documentados en Stage 6; no equivale a remediación.
- [Rollback](ROLLBACK_REFERENCES.json): imágenes anteriores conservadas y referencias reproducibles. Requiere un nuevo plan revisado; no reutilizar planes ya aplicados ni asumir que las revisiones anteriores siguen activas.

CloudFront respondió 200 en `/`, `/healthz`, `/api/health` y `/api/ready`.
Monitoreo anónimo: 401; autenticado: 200. Los nodos simulados Arequipa, Lima y Cusco
estaban online y sin métricas obsoletas. Contadores centrales observados: 408
procesados sintéticos, cero pendientes/fallidos y un archivo histórico dead-letter;
este último no indica un fallo nuevo del despliegue.

## Alcance real de validación

El smoke AWS publicó una marcación ficticia y su duplicado: confirmó un único evento
y resultado `synthetic-cloud-v1` en RDS. Hubo `EVENT_NOT_PROCESSED` iniciales;
el reintento natural unos tres minutos después terminó en processed/duplicate,
sin purga, redrive ni corrección remota. La causa inicial no quedó determinada.
No atribuirla a propagación IAM como hecho probado.

La recepción física central se validó con emulación y MySQL aislado. No se validó
una marcación física/ADMS de extremo a extremo contra RDS desplegado. Que el esquema
y consumer existan en AWS no acredita esa aceptación física.

## Activación pendiente

`FOG_PHYSICAL_PROCESSING_ENABLED=false` y
`FOG_PHYSICAL_INGESTION_ENABLED=false` fueron comprobados tras el despliegue.
La sincronización del nodo físico sigue deshabilitada por configuración; no se
activó un reloj ADMS. Los simuladores continúan con su pipeline existente.

Quedan pendientes: capturas y pruebas con ZKTeco real (orden de campos, stamps,
ACK/reenvíos, reinicio y reloj/zona/DST), SN/IP/token y registros autorizados reales,
validación física contra RDS y autorización independiente para activar cada fase.
No se implementó cálculo laboral, tareo, nómina ni resolución de trabajadores.

Los JSON publicados son evidencia depurada: no contienen secretos, tokens,
configuraciones privadas, estado, tfvars, planes binarios ni imágenes/ZIP.
Los hashes de planes identifican el historial revisado; no son planes ejecutables.

## Intento de activación final

Consultar [checkpoint de activación](ACTIVATION_CHECKPOINT.json). La preparación se
detuvo ante una identidad ya registrada sin política física explícita. El único
plan generado quedó sin cambios y no se aplicó. No se modificaron secretos ni se
arrancó el nodo físico. Se requiere autorizar un nuevo plan de activación antes
de completar la emulación ADMS hasta RDS; el despliegue anterior sigue intacto.

## Activación y aceptación ADMS emulada completadas

[Validación cloud final](ADMS_CLOUD_VALIDATION.json) sustituye el checkpoint previo:
plan aplicado con cinco actualizaciones in-place y ninguna alta/baja/reemplazo.
Ingestion, consumer y reconciliación se habilitaron; backend refrescó su registro
inyectado y DLQ recibió solo la lista compartida de nodos (sin cambiar su código).
Se añadieron únicamente credenciales de una identidad ficticia nueva a los registros.

Dos HTTP ATTLOG pasaron por AdmsDevice, SQLite/outbox, API Gateway, ingestion, SQS,
consumer y RDS. Se comprobaron dos eventos, dos aliases y dos resultados
physical-receipt-v1 sin cálculo laboral. El reenvío mantuvo un único evento local;
la desconexión real de la red Docker dejó una marcación pendiente que drenó al
reconectar. CloudFront confirmó cuatro nodos online durante la comprobación,
incluidos los tres simuladores sin reiniciarlos.

Estado final: flags cloud true; contenedor temporal detenido, sync local false,
volumen retenido, token de ingreso revocado y HTTP 401 observado. Los archivos de
token en texto plano se eliminaron. El registro de telemetría backend conserva la
entrada histórica y su hash en memoria/configuración inyectada: no equivale a una
revocación inmediata de ese canal de heartbeat; su eliminación completa requiere
un futuro refresco backend autorizado. No queda un cliente ni generador en marcha.

El software tiene aceptación cloud con ADMS emulado para revisión de merge y
v0.3.0. El release debe declarar esa frontera; el modelo/firmware ZKTeco real no
está certificado. [Procedimiento de conexión real](CONNECT_REAL_DEVICE.md).
