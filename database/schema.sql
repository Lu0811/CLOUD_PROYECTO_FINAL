-- ====================================================================
-- SISTEMA DE RECURSOS HUMANOS
-- BASE DE DATOS MYSQL
-- Archivo: database/schema.sql
-- ====================================================================

CREATE DATABASE IF NOT EXISTS sistema_rrhh
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE sistema_rrhh;

-- Desactivar temporalmente revisión de claves foráneas para creación limpia
SET FOREIGN_KEY_CHECKS = 0;

-- --------------------------------------------------------------------
-- 1. TABLA: usuarios
-- Roles permitidos: 'Administrador', 'RRHH'
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS usuarios;
CREATE TABLE usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  username VARCHAR(60) NOT NULL UNIQUE,
  email VARCHAR(120) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  rol ENUM('Administrador', 'RRHH') NOT NULL DEFAULT 'RRHH',
  trabajador_id INT NULL COMMENT 'Ficha laboral asociada, si corresponde',
  estado ENUM('Activo', 'Inactivo') NOT NULL DEFAULT 'Activo',
  avatar VARCHAR(255) NULL DEFAULT 'mujer_mestizo_joven_0049.webp',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_usuarios_email (email),
  INDEX idx_usuarios_rol (rol),
  INDEX idx_usuarios_estado (estado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 2. TABLA: trabajadores
-- Modalidades de pago: 'SUELDO_FIJO', 'POR_HORAS'
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS trabajadores;
CREATE TABLE trabajadores (
  id INT AUTO_INCREMENT PRIMARY KEY,
  dni VARCHAR(20) NOT NULL UNIQUE,
  nombres VARCHAR(100) NOT NULL,
  apellidos VARCHAR(100) NOT NULL,
  telefono VARCHAR(25) NULL,
  direccion VARCHAR(255) NULL,
  correo VARCHAR(120) NULL,
  cargo VARCHAR(100) NOT NULL,
  fecha_ingreso DATE NOT NULL,
  fecha_salida DATE NULL,
  tipo_pago ENUM('SUELDO_FIJO', 'POR_HORAS') NOT NULL DEFAULT 'POR_HORAS',
  estado ENUM('Activo', 'Inactivo') NOT NULL DEFAULT 'Activo',
  face_embedding LONGTEXT NULL COMMENT 'Descriptor facial JSON cifrable en reposo',
  face_photo LONGTEXT NULL COMMENT 'Fotografía de referencia para revisión administrativa',
  face_enrolled_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_trabajadores_dni (dni),
  INDEX idx_trabajadores_estado (estado),
  INDEX idx_trabajadores_tipo_pago (tipo_pago),
  INDEX idx_trabajadores_cargo (cargo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS marcaciones_pendientes;
CREATE TABLE marcaciones_pendientes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  tipo ENUM('ENTRADA','SALIDA') NOT NULL,
  fecha DATE NOT NULL,
  hora TIME NOT NULL,
  foto LONGTEXT NOT NULL,
  similitud DECIMAL(6,5) NULL,
  prueba_vida DECIMAL(6,5) NULL,
  motivo VARCHAR(255) NOT NULL,
  latitud DECIMAL(10,8) NULL,
  longitud DECIMAL(11,8) NULL,
  precision_gps DECIMAL(8,2) NULL,
  dispositivo_info VARCHAR(200) NULL,
  estado ENUM('Pendiente','Aprobada','Rechazada') NOT NULL DEFAULT 'Pendiente',
  revisado_por INT NULL,
  comentario_revision VARCHAR(255) NULL,
  revisado_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_marcacion_pendiente_trabajador FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) ON DELETE CASCADE,
  UNIQUE KEY uk_marcacion_pendiente (trabajador_id, fecha, tipo, estado),
  INDEX idx_marcaciones_pendientes_estado (estado, fecha)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 3. TABLA: asistencias
-- Registro diario de marcas de entrada y salida con evidencia fotográfica y GPS
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS asistencias;
CREATE TABLE asistencias (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  fecha DATE NOT NULL,
  hora_entrada TIME NOT NULL,
  hora_salida TIME NULL,
  minutos_trabajados INT NOT NULL DEFAULT 0,
  tarifa_hora DECIMAL(10,2) NULL DEFAULT NULL,
  observacion VARCHAR(255) NULL,
  estado ENUM('Completa', 'Pendiente', 'Aprobado', 'Incompleta', 'Revisar') NOT NULL DEFAULT 'Completa',

  -- Evidencia fotográfica (selfie capturada desde kiosco/dispositivo)
  foto_entrada LONGTEXT NULL COMMENT 'Foto Base64 capturada al marcar entrada',
  foto_salida  LONGTEXT NULL COMMENT 'Foto Base64 capturada al marcar salida',

  -- Geolocalización de entrada
  latitud_entrada  DECIMAL(10,8) NULL COMMENT 'Latitud GPS al marcar entrada',
  longitud_entrada DECIMAL(11,8) NULL COMMENT 'Longitud GPS al marcar entrada',
  precision_entrada DECIMAL(8,2) NULL COMMENT 'Precisión GPS en metros (Entrada)',

  -- Geolocalización de salida
  latitud_salida  DECIMAL(10,8) NULL COMMENT 'Latitud GPS al marcar salida',
  longitud_salida DECIMAL(11,8) NULL COMMENT 'Longitud GPS al marcar salida',
  precision_salida DECIMAL(8,2) NULL COMMENT 'Precisión GPS en metros (Salida)',

  -- Info del dispositivo utilizado
  dispositivo_info VARCHAR(200) NULL COMMENT 'User-Agent o descripción del dispositivo',

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_asistencias_trabajador 
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_asistencias_trabajador_fecha (trabajador_id, fecha),
  INDEX idx_asistencias_fecha (fecha),
  INDEX idx_asistencias_estado (estado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 4. TABLA: horarios
-- Horarios contractuales por día de la semana con vigencia histórica
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS horarios;
CREATE TABLE horarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  dia_semana ENUM('LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO') NOT NULL,
  hora_entrada_esperada TIME NOT NULL,
  hora_salida_esperada TIME NOT NULL,
  minutos_esperados INT NOT NULL DEFAULT 480,
  fecha_inicio_vigencia DATE NOT NULL,
  fecha_fin_vigencia DATE NULL,
  estado ENUM('Activo', 'Inactivo') NOT NULL DEFAULT 'Activo',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_horarios_trabajador 
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_horarios_trabajador (trabajador_id),
  INDEX idx_horarios_vigencia (trabajador_id, fecha_inicio_vigencia, fecha_fin_vigencia)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 5. TABLA: historial_sueldos
-- Historial completo de sueldos fijos (no sobreescribir montos pasados)
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS historial_sueldos;
CREATE TABLE historial_sueldos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  sueldo DECIMAL(10,2) NOT NULL,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NULL,
  motivo VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sueldos_trabajador 
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_sueldos_trabajador_fechas (trabajador_id, fecha_inicio, fecha_fin)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 6. TABLA: perfiles_tarifarios
-- Agrupadores de tarifas (e.g. Masajistas, Operaciones, Limpieza)
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS perfiles_tarifarios;
CREATE TABLE perfiles_tarifarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  descripcion VARCHAR(255) NULL,
  estado ENUM('Activo', 'Inactivo') NOT NULL DEFAULT 'Activo',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 7. TABLA: tarifas
-- Tarifas por hora aplicables por perfil o individual por trabajador con historial
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS tarifas;
CREATE TABLE tarifas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  perfil_id INT NULL,
  trabajador_id INT NULL,
  dias_aplicables VARCHAR(100) NOT NULL, -- Ej: 'Lunes - Viernes', 'Sábado', 'Domingo', 'Todos'
  tarifa_por_hora DECIMAL(10,2) NOT NULL,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NULL,
  estado ENUM('Activo', 'Inactivo') NOT NULL DEFAULT 'Activo',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_tarifas_perfil 
    FOREIGN KEY (perfil_id) REFERENCES perfiles_tarifarios(id) 
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_tarifas_trabajador 
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_tarifas_trabajador (trabajador_id, fecha_inicio, fecha_fin),
  INDEX idx_tarifas_perfil (perfil_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 8. TABLA: horas_extras
-- Registro individual y aprobación de horas extras
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS horas_extras;
CREATE TABLE horas_extras (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  fecha DATE NOT NULL,
  minutos INT NOT NULL,
  tarifa_aplicada DECIMAL(10,2) NOT NULL,
  monto DECIMAL(10,2) NOT NULL,
  estado ENUM('PENDIENTE', 'APROBADA', 'RECHAZADA', 'PAGADA') NOT NULL DEFAULT 'PENDIENTE',
  observacion VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_horas_extras_trabajador 
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_horas_extras_trabajador_fecha (trabajador_id, fecha),
  INDEX idx_horas_extras_estado (estado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 9. TABLA: control_tiempo
-- Registro histórico de movimientos de minutos pendientes, recuperación y extras
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS control_tiempo;
CREATE TABLE control_tiempo (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  fecha DATE NOT NULL,
  tipo_movimiento ENUM('PENDIENTE', 'RECUPERACION', 'ADICIONAL', 'HORA_EXTRA') NOT NULL,
  minutos INT NOT NULL, -- Positivo si suma a favor del trabajador, negativo si es deuda
  saldo_resultante INT NOT NULL DEFAULT 0,
  descripcion VARCHAR(255) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_control_tiempo_trabajador 
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_control_tiempo_trabajador (trabajador_id, fecha)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 10. TABLA: catalogo_trabajos_extras
-- Catálogo de servicios adicionales prestados (ej. limpieza piscina)
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS catalogo_trabajos_extras;
CREATE TABLE catalogo_trabajos_extras (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  descripcion VARCHAR(255) NULL,
  precio_actual DECIMAL(10,2) NOT NULL,
  estado ENUM('Activo', 'Inactivo') NOT NULL DEFAULT 'Activo',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 11. TABLA: registro_trabajos_extras
-- Cada trabajo realizado por un trabajador es un registro individual
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS registro_trabajos_extras;
CREATE TABLE registro_trabajos_extras (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  trabajo_id INT NOT NULL,
  fecha DATE NOT NULL,
  precio_aplicado DECIMAL(10,2) NOT NULL,
  observacion VARCHAR(255) NULL,
  estado ENUM('Registrado', 'Pendiente', 'Aprobado', 'Pagado', 'Anulado') NOT NULL DEFAULT 'Registrado',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_reg_trabajos_trabajador 
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_reg_trabajos_catalogo 
    FOREIGN KEY (trabajo_id) REFERENCES catalogo_trabajos_extras(id) 
    ON UPDATE CASCADE,
  INDEX idx_reg_trabajos_trabajador (trabajador_id, fecha),
  INDEX idx_reg_trabajos_estado (estado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 12. TABLA: descuentos
-- Descuentos al personal (adelantos, consumos, penalidades)
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS descuentos;
CREATE TABLE descuentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  concepto VARCHAR(120) NOT NULL,
  monto DECIMAL(10,2) NOT NULL,
  fecha DATE NOT NULL,
  observacion VARCHAR(255) NULL,
  estado ENUM('PENDIENTE', 'APROBADO', 'APLICADO', 'PAGADO', 'ANULADO') NOT NULL DEFAULT 'APLICADO',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  monto_amortizado DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  saldo_pendiente DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  CONSTRAINT fk_descuentos_trabajador 
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_descuentos_trabajador (trabajador_id, fecha),
  INDEX idx_descuentos_estado (estado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 13. TABLA: calendario_laboral
-- Feriados, campañas y fechas especiales
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS calendario_laboral;
CREATE TABLE calendario_laboral (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NOT NULL,
  tipo ENUM('FERIADO', 'CAMPANA', 'FECHA_ESPECIAL', 'PERIODO_ESPECIAL') NOT NULL DEFAULT 'FERIADO',
  tipo_modificacion_tarifa ENUM('PORCENTAJE', 'MONTO_FIJO', 'NINGUNA') NOT NULL DEFAULT 'NINGUNA',
  valor DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  estado ENUM('Activo', 'Inactivo') NOT NULL DEFAULT 'Activo',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_calendario_fechas (fecha_inicio, fecha_fin)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 14. TABLA: pagos
-- Liquidación mensual de planilla por trabajador
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS pagos;
CREATE TABLE pagos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  mes INT NOT NULL, -- 1 a 12
  anio INT NOT NULL,
  horas_trabajadas_minutos INT NOT NULL DEFAULT 0,
  pago_base DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  horas_extras DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  trabajos_extras DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  descuentos DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  total DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  estado ENUM('PENDIENTE', 'CALCULADO', 'PAGADO', 'ANULADO') NOT NULL DEFAULT 'CALCULADO',
  fecha_pago DATETIME NULL,
  pagado_por_usuario_id INT NULL,
  pagado_por_nombre VARCHAR(100) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_pagos_trabajador 
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE KEY uk_pagos_trabajador_mes_anio (trabajador_id, mes, anio),
  INDEX idx_pagos_periodo (anio, mes),
  INDEX idx_pagos_estado (estado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS historial_pagos;
CREATE TABLE historial_pagos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  pago_id INT NOT NULL,
  trabajador_id INT NOT NULL,
  mes INT NOT NULL,
  anio INT NOT NULL,
  estado_anterior VARCHAR(20) NULL,
  estado_nuevo VARCHAR(20) NOT NULL,
  monto DECIMAL(10,2) NOT NULL,
  usuario_id INT NULL,
  usuario_nombre VARCHAR(100) NOT NULL,
  fecha_hora DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  observacion VARCHAR(255) NULL,
  CONSTRAINT fk_historial_pago_pago FOREIGN KEY (pago_id) REFERENCES pagos(id) ON DELETE CASCADE,
  CONSTRAINT fk_historial_pago_trabajador FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) ON DELETE CASCADE,
  INDEX idx_historial_pago_trabajador_fecha (trabajador_id, fecha_hora),
  INDEX idx_historial_pago_periodo (anio, mes)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 15. TABLA: gratificaciones
-- Resumen semestral de gratificación (Julio / Diciembre)
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS gratificaciones;
CREATE TABLE gratificaciones (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  anio INT NOT NULL,
  periodo ENUM('JULIO', 'DICIEMBRE') NOT NULL,
  total DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  estado ENUM('CALCULADO', 'APROBADO', 'PAGADO') NOT NULL DEFAULT 'CALCULADO',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_gratificaciones_trabajador 
    FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE KEY uk_gratificaciones_trabajador (trabajador_id, anio, periodo),
  INDEX idx_gratificaciones_periodo (anio, periodo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 16. TABLA: detalle_gratificacion
-- Detalle mensual que compone la gratificación semestral
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS detalle_gratificacion;
CREATE TABLE detalle_gratificacion (
  id INT AUTO_INCREMENT PRIMARY KEY,
  gratificacion_id INT NOT NULL,
  mes VARCHAR(30) NOT NULL, -- Ej: 'ENERO', 'FEBRERO', etc.
  tarifa_hora DECIMAL(10,2) NOT NULL DEFAULT 6.00,
  pago_base_mes DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  horas_trabajadas VARCHAR(20) NOT NULL DEFAULT '00:00',
  gratificacion_mes DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_detalle_grat_cabecera 
    FOREIGN KEY (gratificacion_id) REFERENCES gratificaciones(id) 
    ON DELETE CASCADE ON UPDATE CASCADE,
  INDEX idx_detalle_grat_cabecera (gratificacion_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------------------
-- 17. TABLA: historial_auditoria
-- Registro de cambios críticos (tarifas, sueldos, asistencias, etc.)
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS historial_auditoria;
CREATE TABLE historial_auditoria (
  id INT AUTO_INCREMENT PRIMARY KEY,
  tabla_afectada VARCHAR(60) NOT NULL,
  registro_id INT NOT NULL,
  tipo_accion VARCHAR(60) NOT NULL,
  valor_anterior TEXT NULL,
  nuevo_valor TEXT NULL,
  usuario VARCHAR(100) NOT NULL DEFAULT 'Admin RRHH',
  fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_auditoria_tabla (tabla_afectada, registro_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
