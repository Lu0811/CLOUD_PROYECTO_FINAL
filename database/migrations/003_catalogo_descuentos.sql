-- ====================================================================
-- Migración 003: catálogo de conceptos de descuento
-- Compatible con MySQL 5.7+. Idempotente: puede ejecutarse más de una vez.
--
-- Hasta ahora los conceptos de descuento eran una lista fija en la pantalla.
-- Con este catálogo se pueden escribir conceptos nuevos que quedan para las
-- próximas veces, sin repetir uno que ya existe.
--
-- La clave única usa la intercalación utf8mb4_unicode_ci, que no distingue
-- mayúsculas ni tildes ("Adelanto" = "ADELANTO" = "Adélanto").
--
-- No elimina datos.
-- ====================================================================

CREATE TABLE IF NOT EXISTS catalogo_descuentos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  estado ENUM('Activo', 'Inactivo') NOT NULL DEFAULT 'Activo',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_catalogo_descuentos_nombre (nombre)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Conceptos de siempre (los que tenía la lista fija).
INSERT IGNORE INTO catalogo_descuentos (nombre) VALUES
  ('Adelanto de sueldo'),
  ('Préstamo de caja / Empresa'),
  ('Inasistencia o tardanzas'),
  ('Descuento por consumo / rotura'),
  ('Otro motivo de descuento');

-- Conceptos que ya se usaron en descuentos registrados.
INSERT IGNORE INTO catalogo_descuentos (nombre)
SELECT DISTINCT LEFT(TRIM(concepto), 100) FROM descuentos
WHERE concepto IS NOT NULL AND TRIM(concepto) <> '';
