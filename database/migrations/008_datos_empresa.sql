-- ====================================================================
-- Migración 008: datos de la empresa (encabezado de boletas y reportes)
-- Compatible con MySQL 5.7+. Idempotente: puede ejecutarse más de una vez.
--
-- Razón social, RUC, dirección y teléfono que salen impresos en los tickets,
-- constancias de pago y recibos de gratificación. Los edita el administrador
-- en Administración → Datos de la empresa.
--
-- No elimina datos.
-- ====================================================================

CREATE TABLE IF NOT EXISTS empresa (
  id TINYINT PRIMARY KEY,                 -- siempre 1: una sola empresa
  razon_social VARCHAR(150) NOT NULL,
  nombre_comercial VARCHAR(100) NULL,
  ruc CHAR(11) NULL,
  direccion VARCHAR(200) NULL,
  telefono VARCHAR(40) NULL,
  actualizado_por VARCHAR(100) NULL,
  actualizado_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Valor inicial: solo el nombre. RUC y dirección los completa el administrador.
INSERT IGNORE INTO empresa (id, razon_social, nombre_comercial) VALUES (1, 'MI EMPRESA', 'MI EMPRESA');
