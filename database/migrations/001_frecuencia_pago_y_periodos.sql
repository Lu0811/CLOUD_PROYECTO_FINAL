-- ====================================================================
-- Migración 001: frecuencia de pago (semanal/mensual) y pagos por período
-- Compatible con MySQL 5.7+. Idempotente: puede ejecutarse más de una vez.
--
-- Cambios:
--  1. Nueva tabla frecuencias_pago (historial con vigencia por trabajador).
--     A cada trabajador existente se le asigna MENSUAL desde su fecha de
--     ingreso, que es como el sistema pagaba hasta ahora.
--  2. pagos: columnas frecuencia, periodo_inicio y periodo_fin. Los pagos
--     existentes se completan con el mes que ya tenían (1.º al último día).
--     El índice único pasa de (trabajador, mes, año) a (trabajador, inicio
--     del período), porque un mes puede tener varios pagos semanales.
--     mes/anio se conservan: indican el mes en que termina el período.
--  3. Nueva tabla pago_amortizaciones: qué descuentos (y cuánto) se
--     cobraron en cada pago confirmado.
--
-- No elimina datos.
-- ====================================================================

-- 1. Historial de frecuencia de pago -----------------------------------
CREATE TABLE IF NOT EXISTS frecuencias_pago (
  id INT AUTO_INCREMENT PRIMARY KEY,
  trabajador_id INT NOT NULL,
  frecuencia ENUM('SEMANAL', 'MENSUAL') NOT NULL,
  fecha_inicio DATE NOT NULL,
  fecha_fin DATE NULL,
  motivo VARCHAR(255) NULL,
  creado_por VARCHAR(100) NOT NULL DEFAULT 'Sistema',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_frecuencias_pago_trabajador FOREIGN KEY (trabajador_id) REFERENCES trabajadores(id),
  UNIQUE KEY uk_frecuencias_pago_inicio (trabajador_id, fecha_inicio),
  INDEX idx_frecuencias_pago_vigencia (trabajador_id, fecha_inicio, fecha_fin)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO frecuencias_pago (trabajador_id, frecuencia, fecha_inicio, fecha_fin, motivo, creado_por)
SELECT t.id, 'MENSUAL', t.fecha_ingreso, NULL, 'Frecuencia inicial (migración 001)', 'Migración'
FROM trabajadores t
WHERE NOT EXISTS (SELECT 1 FROM frecuencias_pago f WHERE f.trabajador_id = t.id);

-- 2. Pagos por período ----------------------------------------------------
SET @db := DATABASE();

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = @db AND table_name = 'pagos' AND column_name = 'frecuencia') = 0,
  "ALTER TABLE pagos ADD COLUMN frecuencia ENUM('SEMANAL','MENSUAL') NOT NULL DEFAULT 'MENSUAL' AFTER anio",
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = @db AND table_name = 'pagos' AND column_name = 'periodo_inicio') = 0,
  'ALTER TABLE pagos ADD COLUMN periodo_inicio DATE NULL AFTER frecuencia, ADD COLUMN periodo_fin DATE NULL AFTER periodo_inicio',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE pagos
SET periodo_inicio = STR_TO_DATE(CONCAT(anio, '-', LPAD(mes, 2, '0'), '-01'), '%Y-%m-%d'),
    periodo_fin = LAST_DAY(STR_TO_DATE(CONCAT(anio, '-', LPAD(mes, 2, '0'), '-01'), '%Y-%m-%d'))
WHERE periodo_inicio IS NULL;

ALTER TABLE pagos MODIFY COLUMN periodo_inicio DATE NOT NULL, MODIFY COLUMN periodo_fin DATE NOT NULL;

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = @db AND table_name = 'pagos' AND index_name = 'uk_pagos_trabajador_periodo') = 0,
  'ALTER TABLE pagos ADD UNIQUE KEY uk_pagos_trabajador_periodo (trabajador_id, periodo_inicio)',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = @db AND table_name = 'pagos' AND index_name = 'idx_pagos_trabajador_rango') = 0,
  'ALTER TABLE pagos ADD INDEX idx_pagos_trabajador_rango (trabajador_id, periodo_inicio, periodo_fin, estado)',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Se retira el índice "un pago por mes" (los pagos semanales comparten mes).
SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = @db AND table_name = 'pagos' AND index_name = 'uk_pagos_trabajador_mes_anio') > 0,
  'ALTER TABLE pagos DROP INDEX uk_pagos_trabajador_mes_anio',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 3. Descuentos cobrados en cada pago --------------------------------------
CREATE TABLE IF NOT EXISTS pago_amortizaciones (
  id INT AUTO_INCREMENT PRIMARY KEY,
  pago_id INT NOT NULL,
  descuento_id INT NOT NULL,
  monto DECIMAL(10,2) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_pago_amortizaciones_pago FOREIGN KEY (pago_id) REFERENCES pagos(id),
  CONSTRAINT fk_pago_amortizaciones_descuento FOREIGN KEY (descuento_id) REFERENCES descuentos(id),
  UNIQUE KEY uk_pago_amortizaciones (pago_id, descuento_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
