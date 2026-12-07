# Sistema de Recursos Humanos

Sistema web para gestionar asistencia, tareo, pagos, horas extra, descuentos y gratificaciones de trabajadores.

## Arquitectura actual

- **Backend**: Express permanente en EC2 ARM64, Nginx y systemd; RDS MySQL con TLS.
- **Frontend**: Next.js de producción en la misma EC2, publicado con Nginx y HTTPS.
- **Fog / ZKTeco**: código conservado, sin activar dispositivos ni simuladores.
- **Local**: se mantiene el desarrollo con Express y Next.js en la misma PC.

## Tech Stack

| Capa | Tecnología |
|------|-----------|
| Frontend | Next.js 16, React 19, Tailwind CSS, shadcn/ui |
| Backend | Express.js, MySQL (mysql2), JWT |
| Cloud | EC2, Systems Manager, RDS, Secrets Manager, S3 |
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
# 009 permanece pendiente: no aplicar durante la Etapa 2.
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

Consultar [deploy/ec2/README.md](deploy/ec2/README.md) para despliegue, acceso por SSM, actualización y reinicio. La arquitectura actual está en [ARQUITECTURA.md](ARQUITECTURA.md).

Aplicación cloud: **https://52.201.26.26**. No requiere procesos locales ni túneles.

Actualizar solo frontend: `python3 deploy/ec2/deploy-frontend.py`.
HTTPS y renovación: `python3 deploy/ec2/configure-https.py`.
Ver [procedimiento actualizado](deploy/ec2/README.md#etapa-3--frontend-y-https).

Para desarrollo local se conservan `npm run dev` y Express local. Para diagnóstico
remoto también se conserva el túnel SSM: `BACKEND_URL=http://127.0.0.1:8080 npm run dev`.

## Licencia

MIT
