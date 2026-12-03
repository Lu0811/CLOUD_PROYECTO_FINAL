# Sistema de Recursos Humanos

Sistema web para gestionar asistencia, tareo, pagos, horas extra, descuentos y gratificaciones de trabajadores. Diseñado con arquitectura **fog + serverless** para operar múltiples locales con relojes biométricos, centralizando los datos en la nube.

## Arquitectura

```
                 AWS (Serverless)
┌─────────────────────────────────────────┐
│  CloudFront / API Gateway               │
│    ├── Next.js (SSR) → Lambda / Amplify │
│    └── /api/*  → Lambda (Express)       │
│                   └── RDS MySQL         │
└──────┬──────────────┬──────────────┬────┘
       │              │              │
   Local 1       Local 2       Local N
  fog-agent      fog-agent      fog-agent
  ZKTeco LAN     ZKTeco LAN     ZKTeco LAN
```

- **Cloud**: API serverless en AWS Lambda + base de datos RDS MySQL.
- **Fog**: Cada local tiene una PC con un agente que sincroniza marcaciones del reloj biométrico hacia la BD central.
- **Local**: También funciona en una sola PC sin AWS (modo desarrollo).

## Tech Stack

| Capa | Tecnología |
|------|-----------|
| Frontend | Next.js 16, React 19, Tailwind CSS, shadcn/ui |
| Backend | Express.js, MySQL (mysql2), JWT |
| Serverless | AWS Lambda (serverless-http) |
| Biométrico | ZKTeco via TCP |

## Instalación (modo local)

### Requisitos

- Node.js 20+
- MySQL 8+

### 1. Clonar e instalar dependencias

```bash
git clone https://github.com/tu-usuario/sistema-rrhh.git
cd sistema-rrhh
npm install
cd backend && npm install && cd ..
```

### 2. Crear la base de datos

```sql
CREATE DATABASE sistema_rrhh;
```

Importar el schema y migraciones:

```bash
mysql -u root -p sistema_rrhh < database/schema.sql
mysql -u root -p sistema_rrhh < database/migrations/001_create_user_settings.sql
mysql -u root -p sistema_rrhh < database/migrations/002_add_foto_gps.sql
mysql -u root -p sistema_rrhh < database/migrations/003_add_face_attendance.sql
mysql -u root -p sistema_rrhh < database/migrations/004_payment_history.sql
mysql -u root -p sistema_rrhh < database/migrations/005_add_cargos_catalog.sql
mysql -u root -p sistema_rrhh < database/migrations/006_add_pay_frequency.sql
mysql -u root -p sistema_rrhh < database/migrations/007_add_horario_fijo.sql
mysql -u root -p sistema_rrhh < database/migrations/008_add_rate_schedule.sql
mysql -u root -p sistema_rrhh < database/migrations/009_locales_multitienda.sql
```

### 3. Configurar variables de entorno

Copiar el ejemplo y editar:

```bash
cp backend/.env.example backend/.env
```

Ajustar `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` y `JWT_SECRET`.

### 4. Ejecutar

```bash
# Terminal 1 — Backend
npm run dev:backend

# Terminal 2 — Frontend
npm run dev
```

Abrir `http://localhost:3000`.

## Despliegue en AWS

Consultar [ARQUITECTURA.md](ARQUITECTURA.md) para los pasos de migración a Lambda + RDS y la configuración de los fog agents por local.

## Licencia

MIT
