-- Migración 009: Soporte multi-local (varias tiendas/sedes)
-- Agrega tabla de locales y columna local_id opcional en las tablas principales.
-- Compatible hacia atrás: local_id NULL = sistema de un solo local (modo actual).

CREATE TABLE IF NOT EXISTS locales (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  direccion VARCHAR(255) NULL,
  telefono VARCHAR(20) NULL,
  responsable VARCHAR(100) NULL,
  zk_ip VARCHAR(45) NULL COMMENT 'IP del reloj biométrico del local',
  zk_port INT NULL DEFAULT 4370,
  zk_comm_key INT NULL DEFAULT 0,
  estado ENUM('Activo','Inactivo') NOT NULL DEFAULT 'Activo',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Columna local_id en trabajadores (a qué local pertenece)
SET @col_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'trabajadores' AND COLUMN_NAME = 'local_id');
SET @sql = IF(@col_exists = 0,
  'ALTER TABLE trabajadores ADD COLUMN local_id INT NULL AFTER estado, ADD INDEX idx_trabajadores_local (local_id)',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Columna local_id en asistencias (en qué local se registró)
SET @col_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'asistencias' AND COLUMN_NAME = 'local_id');
SET @sql = IF(@col_exists = 0,
  'ALTER TABLE asistencias ADD COLUMN local_id INT NULL AFTER dispositivo_info, ADD INDEX idx_asistencias_local (local_id)',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Columna local_id en dispositivos_vinculados (cada reloj pertenece a un local)
-- The biometrico_dispositivo table replaces this optional legacy table in newer installations.
SET @table_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.TABLES
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dispositivos_vinculados');
SET @col_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'dispositivos_vinculados' AND COLUMN_NAME = 'local_id');
SET @sql = IF(@table_exists > 0 AND @col_exists = 0,
  'ALTER TABLE dispositivos_vinculados ADD COLUMN local_id INT NULL, ADD INDEX idx_dispositivos_local (local_id)',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
