# Arquitectura del Sistema RRHH

## Etapa 2: backend tradicional en EC2

El frontend Next.js se ejecuta en el MacBook. Sus peticiones relativas `/api/*`
pasan por el rewrite existente a `BACKEND_URL=http://127.0.0.1:8080`.
Ese puerto local pertenece al túnel cifrado de AWS Systems Manager y termina en
Nginx (`127.0.0.1:8080`) en EC2. Nginx preserva `/api/*` y reenvía a Express
(`127.0.0.1:3001`). Express accede a RDS MySQL con `rrhh_app`, TLS y validación
CA/hostname. No hay puertos de entrada abiertos en EC2.

EC2 usa Amazon Linux 2023 ARM64, Node.js 24 LTS y systemd. El servicio lee un
secreto dedicado de Secrets Manager en memoria al arrancar. Terraform administra
el contenedor del secreto, nunca su valor. El rol de instancia permite SSM,
lectura de ese secreto y lectura del prefijo de artefactos privados en S3.

La configuración `DEPLOY_MODE=cloud` evita la sincronización biométrica automática.
El código ZKTeco y `fog/biometric-agent.js` se conserva. No se arranca el agente ni
se intenta conectar con relojes reales. La decisión entre relojes físicos y
simulados sigue pendiente.

## Desarrollo local

Se mantienen `backend/src/server.js`, `server.mjs` y los rewrites de Next.js.
Sin `BACKEND_URL`, el frontend usa Express local en `127.0.0.1:3001`.
`DEPLOY_MODE` local o ausente conserva el comportamiento original; configurar
`DEPLOY_MODE=cloud` también en desarrollo si se desea evitar sincronización.

## Siguientes etapas

EC2 está preparada para alojar Next.js en el puerto 3000, pero el frontend aún
no se despliega. Nginx reserva `/` para esta futura configuración. Fog y mejoras
serverless se evaluarán después. El adaptador Lambda y la plantilla SAM
preliminares fueron retirados; no pertenecen al despliegue actual.

La migración `009_locales_multitienda.sql` permanece pendiente y no se aplica
en esta etapa. Las capacidades multi-local dependientes de ella no se activan.

Ver [procedimiento EC2](deploy/ec2/README.md) y
[infraestructura existente](infrastructure/terraform/README.md).
