# Sistema de Recursos Humanos

Sistema web para gestionar asistencia, tareo, pagos, horas extra, descuentos y gratificaciones de trabajadores.

## Arquitectura actual

- **Frontend y backend**: Next.js y Express ARM64 en ECS Fargate, ALB y CloudFront; RDS MySQL con TLS. EC2 permanece detenido como respaldo.
- **Pipeline Fog**: SQLite + transactional outbox → API Gateway → Lambda Ingestion → SQS → Lambda Consumer → RDS; tres simuladores operativos.
- **ADMS/iClock**: recepción durable y regla `physical-receipt-v1` implementadas y desplegadas. Recepción/procesamiento físico central habilitados para identidades autorizadas; recorrido ADMS emulado hasta RDS validado. Nodo temporal detenido, sincronización apagada y credencial central revocada; hardware real pendiente.
- **Infraestructura**: Terraform como fuente de verdad. No se calcula asistencia laboral desde la recepción física.
- **Evidencias**: [despliegue consolidado](deploy/physical/README.md) y [activación pendiente](deploy/physical/ACTIVATION_CHECKPOINT.json). La validación emulada no acredita interoperabilidad ZKTeco real. Véase la evidencia cloud y las limitaciones de hardware antes de publicar v0.3.0.
- **Local**: desarrollo con Express y Next.js; Fog físico en proyecto Docker independiente.

## Tech Stack

| Capa | Tecnología |
|------|-----------|
| Frontend | Next.js 16, React 19, Tailwind CSS, shadcn/ui |
| Backend | Express.js, MySQL (mysql2), JWT |
| Cloud | ECS/Fargate, ECR, ALB, CloudFront, API Gateway, Lambda, SQS, RDS, Secrets Manager; Terraform |
| Biométrico | ADMS/iClock en Fog; integración TCP legacy conservada |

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
