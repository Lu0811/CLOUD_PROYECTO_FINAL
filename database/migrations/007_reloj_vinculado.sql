-- ====================================================================
-- Migración 007: reloj vinculado desde la web
-- Compatible con MySQL 5.7+. Idempotente: puede ejecutarse más de una vez.
--
-- El reloj se busca en la red y se vincula con un botón (sin escribir la IP).
-- Se guarda su número de serie: si el router le cambia la IP, el sistema lo
-- vuelve a encontrar solo. Tiene prioridad sobre ZK_IP/ZK_PORT/ZK_COMM_KEY de
-- backend/.env (que quedan como respaldo).
--
-- No elimina datos.
-- ====================================================================

CREATE TABLE IF NOT EXISTS biometrico_dispositivo (
  id TINYINT PRIMARY KEY,               -- siempre 1: un reloj vinculado
  ip VARCHAR(45) NOT NULL,
  puerto INT NOT NULL DEFAULT 4370,
  clave INT NOT NULL DEFAULT 0,         -- clave de comunicación (Comm Key)
  serie VARCHAR(80) NULL,
  modelo VARCHAR(120) NULL,
  vinculado_at DATETIME NOT NULL,
  vinculado_por VARCHAR(100) NOT NULL,
  actualizado_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
