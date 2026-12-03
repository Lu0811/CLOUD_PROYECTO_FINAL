-- ====================================================================
-- Migración 002: reloj biométrico ZKTeco
-- Compatible con MySQL 5.7+. Idempotente: puede ejecutarse más de una vez.
--
-- Cambios:
--  1. marcaciones_biometrico: cada marcación tal como llega del reloj. La clave
--     única evita duplicados aunque se sincronice muchas veces.
--  2. biometrico_usuarios: usuarios registrados en el reloj (código = DNI y
--     nombre), para ayudar a identificar códigos que no son trabajadores.
--  3. biometrico_sincronizaciones: historial de cada sincronización.
--  4. asistencias: origen del registro (MANUAL, IMPORTACION, BIOMETRICO) y las
--     marcaciones de entrada/salida del reloj (permiten turnos que pasan la
--     medianoche y actualizar un turno abierto cuando llega su salida).
--
-- No elimina datos.
-- ====================================================================

CREATE TABLE IF NOT EXISTS marcaciones_biometrico (
  id INT AUTO_INCREMENT PRIMARY KEY,
  codigo_usuario VARCHAR(20) NOT NULL COMMENT 'ID de usuario en el reloj (DNI)',
  fecha_hora DATETIME NOT NULL COMMENT 'Hora local registrada por el reloj',
  tipo_verificacion TINYINT NULL COMMENT 'Huella, rostro, tarjeta... (código del reloj)',
  estado_reloj TINYINT NULL COMMENT 'Estado enviado por el reloj (no se usa: no distingue entrada/salida)',
  dispositivo VARCHAR(60) NOT NULL DEFAULT '',
  trabajador_id INT NULL,
  procesada TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = ya forma parte de un turno cerrado o se descartó',
  asistencia_id INT NULL,
  observacion VARCHAR(255) NULL COMMENT 'Motivo si no generó asistencia (duplicada, período pagado...)',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_marcacion_biometrico (dispositivo, codigo_usuario, fecha_hora),
  INDEX idx_marcaciones_bio_pendientes (procesada, codigo_usuario, fecha_hora),
  INDEX idx_marcaciones_bio_trabajador (trabajador_id, fecha_hora)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS biometrico_usuarios (
  codigo_usuario VARCHAR(20) NOT NULL PRIMARY KEY,
  nombre VARCHAR(100) NULL,
  actualizado_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS biometrico_sincronizaciones (
  id INT AUTO_INCREMENT PRIMARY KEY,
  iniciada_at DATETIME NOT NULL,
  finalizada_at DATETIME NULL,
  estado ENUM('OK', 'ERROR') NOT NULL,
  disparada_por VARCHAR(100) NOT NULL DEFAULT 'Automática',
  marcaciones_leidas INT NOT NULL DEFAULT 0,
  marcaciones_nuevas INT NOT NULL DEFAULT 0,
  asistencias_actualizadas INT NOT NULL DEFAULT 0,
  desfase_reloj_segundos INT NULL COMMENT 'Hora del reloj menos hora del servidor',
  mensaje VARCHAR(500) NULL,
  INDEX idx_bio_sync_fecha (iniciada_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET @db := DATABASE();

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = @db AND table_name = 'asistencias' AND column_name = 'origen') = 0,
  "ALTER TABLE asistencias ADD COLUMN origen ENUM('MANUAL','IMPORTACION','BIOMETRICO') NOT NULL DEFAULT 'MANUAL' AFTER estado",
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = @db AND table_name = 'asistencias' AND column_name = 'bio_entrada') = 0,
  'ALTER TABLE asistencias ADD COLUMN bio_entrada DATETIME NULL AFTER origen, ADD COLUMN bio_salida DATETIME NULL AFTER bio_entrada',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Un turno del reloj por trabajador y hora de entrada (varios NULL permitidos).
SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = @db AND table_name = 'asistencias' AND index_name = 'uk_asistencias_bio_entrada') = 0,
  'ALTER TABLE asistencias ADD UNIQUE KEY uk_asistencias_bio_entrada (trabajador_id, bio_entrada)',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
