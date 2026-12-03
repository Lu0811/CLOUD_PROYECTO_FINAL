# Arquitectura: Sistema RRHH — Fog + Serverless

Este documento describe la arquitectura del sistema y cómo migrarlo a AWS.
El código está preparado para funcionar en **dos modos** con la misma base de código.

---

## Visión general

```
                           ☁️  AWS (Serverless)
  ┌───────────────────────────────────────────────────────┐
  │                                                       │
  │   CloudFront / API Gateway                            │
  │       │                                               │
  │       ├── Next.js (SSR)  →  S3 + Lambda@Edge         │
  │       │                     o Amplify / Vercel        │
  │       │                                               │
  │       └── /api/*  →  Lambda (Express adaptado)        │
  │                       │                               │
  │                       └── RDS MySQL (BD central)      │
  │                                                       │
  └──────┬──────────────────┬──────────────────┬──────────┘
         │                  │                  │
  ┌──────┴──────┐  ┌───────┴───────┐  ┌───────┴───────┐
  │ 🏪 Local 1  │  │ 🏪 Local 2   │  │ 🏪 Local N   │
  │             │  │              │  │              │
  │ fog-agent   │  │ fog-agent    │  │ fog-agent    │
  │ ZKTeco LAN  │  │ ZKTeco LAN   │  │ ZKTeco LAN   │
  │             │  │              │  │              │
  │ FOG_LOCAL_ID│  │ FOG_LOCAL_ID │  │ FOG_LOCAL_ID │
  │    = 1      │  │    = 2       │  │    = N       │
  └─────────────┘  └──────────────┘  └──────────────┘
```

Cada local/tienda tiene su propia PC con un fog agent y un reloj biométrico.
Los fog agents escriben directamente en la BD central (RDS), identificando
cada marcación con su `local_id`. El sistema RRHH en la nube centraliza y
administra los datos de todos los locales.

---

## Modos de despliegue

### Modo LOCAL (actual, por defecto)

Todo corre en una PC Windows en la red de la empresa.

```
PC Servidor (puerto 3000)
  ├── server.mjs      → Next.js + proxy inverso a /api
  ├── backend/server.js → Express API (puerto 3001) + sync biométrico
  └── MySQL local (puerto 3306)
```

- `DEPLOY_MODE` no definido o `local`
- Instalar Node.js, MySQL, `npm install`, `npm run build` y configurar `backend/.env`
- Acceso: `http://IP-de-la-PC:3000` desde cualquier dispositivo en la LAN

### Modo CLOUD (AWS)

La API y el frontend corren en AWS. El biométrico corre aparte en la empresa.

| Componente | Dónde | Punto de entrada |
|---|---|---|
| Frontend (Next.js) | Amplify / S3+CloudFront / Lambda@Edge | `npm run build` → `.next/` |
| Backend API | Lambda + API Gateway | `backend/src/lambda.js` → `handler` |
| Base de datos | RDS MySQL | `DATABASE_URL` env var |
| Biométrico | PC empresa (fog) | `fog/biometric-agent.js` |

---

## Archivos clave para la migración

| Archivo | Qué es | Relevancia cloud |
|---|---|---|
| `backend/src/lambda.js` | Handler AWS Lambda | **Punto de entrada serverless** |
| `backend/src/app.js` | App Express (sin servidor) | Se reutiliza tal cual en Lambda |
| `backend/src/server.js` | Servidor local (Express + biométrico) | Solo modo local |
| `backend/src/config/db.js` | Pool MySQL | Acepta `DATABASE_URL` (RDS) |
| `backend/src/config/env.js` | Validación de config | Acepta `DATABASE_URL` como alternativa a `DB_PASSWORD` |
| `fog/biometric-agent.js` | Agente fog biométrico | Corre en la empresa, escribe en RDS |
| `server.mjs` | Proxy Next.js → backend | Solo modo local, no se usa en cloud |
| `next.config.mjs` | Config Next.js (rewrites) | En cloud, API Gateway maneja los rewrites |

---

## Variables de entorno

### Para Lambda (backend API)

```env
NODE_ENV=production
DEPLOY_MODE=cloud
DATABASE_URL=mysql://rrhh_app:CONTRASEÑA@mi-rds.xxxx.us-east-1.rds.amazonaws.com:3306/sistema_rrhh?ssl=true
DB_POOL_SIZE=2
JWT_SECRET=<secreto-aleatorio-de-64-caracteres>
JWT_EXPIRES_IN=8h
FRONTEND_URL=https://mi-dominio.com
TRUST_PROXY=2
APIPERU_TOKEN=<token-apiperu-dev>
TZ=America/Lima
```

Notas:
- `DB_POOL_SIZE=2` — Lambda tiene conexiones limitadas; usar RDS Proxy si hay muchas invocaciones concurrentes.
- `DEPLOY_MODE=cloud` — desactiva la sincronización biométrica en el backend.
- `TRUST_PROXY=2` — API Gateway + ALB son 2 proxies delante de Lambda.

### Para el agente fog (PC empresa)

```env
# El agente lee backend/.env. Cambiar la conexión para apuntar a RDS:
DATABASE_URL=mysql://rrhh_app:CONTRASEÑA@mi-rds.xxxx.us-east-1.rds.amazonaws.com:3306/sistema_rrhh?ssl=true
ZK_IP=192.168.1.201
ZK_PORT=4370
ZK_COMM_KEY=0
ZK_FECHA_INICIO=2026-11-29
```

La PC de la empresa necesita acceso a internet (puerto 3306 TCP hacia RDS).

---

## Pasos de migración a AWS

### 1. Base de datos (RDS MySQL)

1. Crear instancia RDS MySQL 8.x en la misma región que Lambda.
2. Importar el schema: `database/schema.sql` + `database/migrations/*.sql`
3. Crear usuario `rrhh_app` con permisos `SELECT, INSERT, UPDATE, DELETE` sobre `sistema_rrhh`.
4. Configurar Security Group: acceso desde Lambda (VPC) y desde la IP pública de la empresa (fog agent).
5. Opcional pero recomendado: RDS Proxy para manejar el pooling de conexiones de Lambda.

### 2. Backend API (Lambda)

1. `cd backend && npm install` (incluye `serverless-http` de optionalDependencies).
2. Crear función Lambda (Node.js 20+, handler: `src/lambda.handler`).
3. Opciones de empaquetado:
   - **SAM**: crear `template.yaml` apuntando a `backend/` como CodeUri.
   - **CDK**: `NodejsFunction` con entry `backend/src/lambda.js`.
   - **Serverless Framework**: `serverless.yml` con handler `src/lambda.handler`.
4. API Gateway HTTP API con ruta catch-all `ANY /api/{proxy+}` → Lambda.
5. Variables de entorno: ver sección anterior.

### 3. Frontend (Next.js)

Opciones:

| Opción | Complejidad | Resultado |
|---|---|---|
| **AWS Amplify Hosting** | Baja | SSR automático, deploy con git push |
| **S3 + CloudFront + Lambda@Edge** | Media | Más control, `next build` + `next export` si es posible |
| **ECS/Fargate** | Alta | Contenedor con `server.mjs` (sin biométrico) |

Para cualquier opción, configurar rewrite de `/api/*` al API Gateway del backend.

### 4. Agentes fog (una PC por local)

Por cada local/tienda:

1. En la PC del local, copiar el proyecto (o solo los archivos necesarios del fog agent).
2. Configurar `backend/.env` con `DATABASE_URL` apuntando a RDS.
3. Configurar `FOG_LOCAL_ID` con el ID del local en la tabla `locales`.
4. Configurar `ZK_IP` con la IP del reloj biométrico del local.
5. `npm install` en raíz y en `backend/`.
6. Ejecutar: `npm run fog:biometric` o `node fog/biometric-agent.js`.
7. Opcional: crear servicio de Windows con NSSM o tarea programada.

---

## Qué NO cambia

- La base de datos MySQL y su schema son idénticos en local y cloud.
- Toda la lógica de negocio del backend (`backend/src/services/`) es la misma.
- El frontend no tiene cambios: `services/api.ts` llama a `/api` relativo.
- El despliegue local se hace manualmente (Node.js, MySQL, `npm install`, `npm run build`).

## Consideraciones de seguridad en cloud

- **RDS**: habilitar SSL (`?ssl=true` en DATABASE_URL), no exponer a internet (Security Groups).
- **JWT_SECRET**: usar AWS Secrets Manager y pasarlo como variable de entorno en Lambda.
- **CORS**: `FRONTEND_URL` debe ser el dominio de producción exacto.
- **Red fog**: cada local necesita una IP pública estática o VPN para llegar a RDS.
  Alternativa: AWS Site-to-Site VPN o AWS Client VPN.

---

## Arquitectura multi-local (varias tiendas)

El sistema está diseñado para que un área de RRHH centralizada gestione
trabajadores y asistencias de **múltiples locales/tiendas**, cada uno con
su propio reloj biométrico.

### Modelo de datos

La migración `009_locales_multitienda.sql` agrega:

- **`locales`**: catálogo de tiendas/sedes (nombre, dirección, IP del reloj).
- **`local_id`** (nullable) en `trabajadores`, `asistencias` y `dispositivos_vinculados`.

Cuando `local_id` es `NULL`, el sistema funciona igual que antes (un solo local).

### Despliegue multi-local (cloud)

```
  RRHH Central (navegador)
       │
       └── https://rrhh.ejemplo.com  →  Lambda + RDS
                                           │
           ┌───────────────────────────────┤
           │               │               │
     Local 1 (PC)    Local 2 (PC)    Local N (PC)
     FOG_LOCAL_ID=1  FOG_LOCAL_ID=2  FOG_LOCAL_ID=N
     ZK_IP=x.x.x.x  ZK_IP=y.y.y.y  ZK_IP=z.z.z.z
```

Cada local tiene:

1. Una PC con el fog agent (`fog/biometric-agent.js`) corriendo como servicio.
2. Un reloj biométrico ZKTeco conectado por LAN a esa PC.
3. `DATABASE_URL` apuntando a RDS (misma BD central).
4. `FOG_LOCAL_ID` con el ID del local en la tabla `locales`.

### Configuración por local

En el `backend/.env` de cada PC local:

```env
DATABASE_URL=mysql://rrhh_app:CONTRASEÑA@mi-rds.xxxx.rds.amazonaws.com:3306/sistema_rrhh?ssl=true
ZK_IP=192.168.1.201
ZK_PORT=4370
ZK_COMM_KEY=0
ZK_FECHA_INICIO=2026-12-01
FOG_LOCAL_ID=1
```

### Pasos para agregar un nuevo local

1. Insertar el local en la tabla `locales` (desde la interfaz web o SQL directo).
2. Instalar Node.js en la PC del local.
3. Copiar el proyecto (o solo `fog/` + `backend/src/config/` + `backend/src/services/`).
4. Configurar `backend/.env` con `DATABASE_URL`, `ZK_*` y `FOG_LOCAL_ID`.
5. Ejecutar `npm run fog:biometric` o registrar como servicio de Windows.
6. Verificar que las marcaciones aparecen en el sistema con el `local_id` correcto.
