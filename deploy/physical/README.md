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
