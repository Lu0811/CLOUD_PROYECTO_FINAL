-- ====================================================================
-- Migración 006: gestión de usuarios del sistema
-- Compatible con MySQL 5.7+. Idempotente: puede ejecutarse más de una vez.
--
--  - debe_cambiar_clave: el usuario entra con una contraseña temporal (creada
--    o restablecida por el administrador) y debe cambiarla por una propia antes
--    de usar el sistema.
--  - El correo pasa a ser opcional (no todo el personal tiene correo).
--
-- No elimina datos.
-- ====================================================================

SET @db := DATABASE();

SET @sql := IF(
  (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = @db AND table_name = 'usuarios' AND column_name = 'debe_cambiar_clave') = 0,
  'ALTER TABLE usuarios ADD COLUMN debe_cambiar_clave TINYINT(1) NOT NULL DEFAULT 0 AFTER estado',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @sql := IF(
  (SELECT IS_NULLABLE FROM information_schema.columns WHERE table_schema = @db AND table_name = 'usuarios' AND column_name = 'email') = 'NO',
  'ALTER TABLE usuarios MODIFY COLUMN email VARCHAR(120) NULL',
  'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
