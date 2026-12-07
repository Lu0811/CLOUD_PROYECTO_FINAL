# Arquitectura del Sistema RRHH

## Etapa 3: aplicación tradicional completa en AWS

URL pública: **https://52.201.26.26**. Nginx termina TLS con un certificado IP de
Let's Encrypt y dirige `/` a Next.js (`127.0.0.1:3000`) y `/api` / `/api/*`
a Express (`127.0.0.1:3001`), conservando las rutas. No existen rutas API propias
de Next.js en `app/`. Los headers reenviados se reemplazan con la IP real del
cliente y el esquema de Nginx; Express confía únicamente en loopback.

El navegador usa `/api` relativo y JWT en sessionStorage según la implementación
original. No se incorporan secretos ni URLs internas en `NEXT_PUBLIC_*`. El
servidor personalizado `server.mjs` se conserva para producción y desarrollo;
no se usa `standalone`, incompatible con este servidor personalizado.

Next.js y Express tienen servicios systemd independientes y usuarios sin
privilegios. El frontend se compila con Node.js 24 y `npm ci` directamente en
ARM64 Linux; nunca se transfieren dependencias macOS. Su servicio no recibe
secretos y tiene bloqueado el acceso a IMDS. Las entregas frontend son
independientes de las del backend y conservan una ruta de rollback.

Express accede a RDS con `rrhh_app`, TLS, CA oficial y validación de hostname.
El secreto de aplicación se carga en memoria. Los artefactos usan el bucket S3
privado existente. Terraform administra la misma EC2, RDS y State, una Elastic IP
que sustituye la IPv4 dinámica y las reglas públicas 80/443. SSH y los puertos
3000/3001/8080 permanecen cerrados en el Security Group.

HTTP solo atiende ACME y redirección HTTPS. La renovación shortlived se comprueba
cada seis horas con systemd y recarga Nginx mediante un deploy hook. El puerto
loopback 8080 conserva el acceso de diagnóstico mediante SSM. Usuarios finales
no dependen del MacBook ni de un túnel.

`DEPLOY_MODE=cloud` mantiene desactivada la sincronización biométrica automática.
ZKTeco y Fog se conservan sin activar dispositivos o simuladores.

## Desarrollo local

Se mantienen `backend/src/server.js`, `server.mjs` y los rewrites de Next.js.
Sin `BACKEND_URL`, el frontend usa Express local en `127.0.0.1:3001`.
`DEPLOY_MODE` local o ausente conserva el comportamiento original; configurar
`DEPLOY_MODE=cloud` también en desarrollo si se desea evitar sincronización.

## Siguientes etapas

Fog y mejoras serverless se evaluarán en la Etapa 4, aún no iniciada. La decisión
entre relojes físicos y simulados sigue pendiente. La migración
`009_locales_multitienda.sql` no fue modificada ni aplicada; sus capacidades
multi-local no se activan en esta etapa.

Ver [procedimiento EC2](deploy/ec2/README.md) e
[infraestructura](infrastructure/terraform/README.md).
