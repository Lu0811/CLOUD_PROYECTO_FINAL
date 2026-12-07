-- ====================================================================
-- Migración 012: dispositivos ADMS (push desde la nube)
-- Compatible con MySQL 5.7+. Idempotente: puede ejecutarse más de una vez.
--
-- Los relojes ZKTeco en modo ADMS envían marcaciones por HTTP al servidor.
-- En lugar de buscar relojes en la red local (pull), el servidor recibe
-- las conexiones de los relojes y los registra por número de serie (SN).
--
-- No elimina datos.
-- ====================================================================

-- Dispositivos que se han conectado por ADMS (protocolo push HTTP).
-- Un reloj se registra la primera vez que hace handshake con /iclock/cdata.
CREATE TABLE IF NOT EXISTS biometrico_dispositivo_adms (
  id INT AUTO_INCREMENT PRIMARY KEY,
  serie VARCHAR(80) NOT NULL COMMENT 'Número de serie (SN) del reloj',
  modelo VARCHAR(120) NULL,
  firmware VARCHAR(120) NULL,
  ip_origen VARCHAR(45) NULL COMMENT 'IP desde la que se conectó (informativo)',
  push_version VARCHAR(20) NULL COMMENT 'Versión del protocolo push',
  ultimo_contacto DATETIME NULL COMMENT 'Última vez que el reloj hizo polling',
  marcaciones_recibidas INT NOT NULL DEFAULT 0,
  activo TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = aceptar marcaciones; 0 = ignorar',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  actualizado_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_adms_serie (serie)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cola de comandos pendientes para enviar al reloj en /iclock/getrequest.
CREATE TABLE IF NOT EXISTS biometrico_adms_comandos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  dispositivo_id INT NOT NULL,
  comando VARCHAR(500) NOT NULL COMMENT 'Texto del comando (ej. CHECK, INFO, REBOOT)',
  estado ENUM('PENDIENTE','ENVIADO','RESPONDIDO','ERROR') NOT NULL DEFAULT 'PENDIENTE',
  respuesta TEXT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  enviado_at DATETIME NULL,
  respondido_at DATETIME NULL,
  INDEX idx_adms_cmd_device (dispositivo_id, estado),
  CONSTRAINT fk_adms_cmd_device FOREIGN KEY (dispositivo_id) REFERENCES biometrico_dispositivo_adms(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Columna dispositivo de marcaciones_biometrico: marcarla como ADMS cuando viene del push.
-- La columna ya existe (varchar 60, default ''), así que no hay que crearla.
