-- ====================================================================
-- Migración 005: catálogo de cargos
-- Compatible con MySQL 5.7+. Idempotente: puede ejecutarse más de una vez.
--
-- Al registrar o editar un trabajador, el cargo se elige de esta lista o se
-- escribe uno nuevo (queda para la próxima vez) sin repetir uno existente.
-- La clave única con utf8mb4_unicode_ci no distingue mayúsculas ni tildes.
--
-- No elimina datos.
-- ====================================================================

CREATE TABLE IF NOT EXISTS catalogo_cargos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  estado ENUM('Activo', 'Inactivo') NOT NULL DEFAULT 'Activo',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_catalogo_cargos_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cargos que ya tienen los trabajadores registrados.
INSERT IGNORE INTO catalogo_cargos (nombre)
SELECT DISTINCT LEFT(TRIM(cargo), 100) FROM trabajadores
WHERE cargo IS NOT NULL AND TRIM(cargo) <> '';
