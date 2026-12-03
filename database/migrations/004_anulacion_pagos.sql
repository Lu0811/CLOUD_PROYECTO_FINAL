-- ====================================================================
-- Migración 004: anulación de pagos confirmados
-- Compatible con MySQL 5.7+. Idempotente: puede ejecutarse más de una vez.
--
-- Un pago confirmado se puede ANULAR (con motivo). El pago anulado:
--  - se conserva como registro (no se borra) con quién, cuándo y por qué;
--  - no se puede reactivar: para volver a pagar ese período se genera un pago nuevo.
--
-- Para que el pago nuevo y el anulado del mismo período convivan, la clave única
-- (trabajador, inicio del período) pasa a aplicar solo a los pagos NO anulados,
-- mediante la columna calculada periodo_vigente (NULL si está anulado).
--
-- No elimina datos.
-- ====================================================================

SET @db := DATABASE();

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = @db AND table_name = 'pagos' AND column_name = 'anulado') = 0,
  'ALTER TABLE pagos
     ADD COLUMN anulado TINYINT(1) NOT NULL DEFAULT 0 AFTER pagado_por_nombre,
     ADD COLUMN anulado_at DATETIME NULL AFTER anulado,
     ADD COLUMN anulado_por_usuario_id INT NULL AFTER anulado_at,
     ADD COLUMN anulado_por_nombre VARCHAR(100) NULL AFTER anulado_por_usuario_id,
     ADD COLUMN motivo_anulacion VARCHAR(255) NULL AFTER anulado_por_nombre',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = @db AND table_name = 'pagos' AND column_name = 'periodo_vigente') = 0,
  'ALTER TABLE pagos ADD COLUMN periodo_vigente DATE AS (IF(anulado = 1, NULL, periodo_inicio)) STORED AFTER motivo_anulacion',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = @db AND table_name = 'pagos' AND index_name = 'uk_pagos_trabajador_periodo_vigente') = 0,
  'ALTER TABLE pagos ADD UNIQUE KEY uk_pagos_trabajador_periodo_vigente (trabajador_id, periodo_vigente)',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- La clave anterior impedía tener el pago anulado y el nuevo del mismo período.
SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = @db AND table_name = 'pagos' AND index_name = 'uk_pagos_trabajador_periodo') > 0,
  'ALTER TABLE pagos DROP INDEX uk_pagos_trabajador_periodo',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
