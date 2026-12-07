-- Additive operational metadata; original DLQ body is recoverable, including malformed messages.
CREATE TABLE IF NOT EXISTS fog_dlq_failures (
  failure_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  message_id VARCHAR(128) NOT NULL,
  source_arn VARCHAR(512) NOT NULL,
  event_id VARCHAR(256) NULL,
  node_id VARCHAR(256) NULL,
  body_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  body_base64 MEDIUMTEXT CHARACTER SET ascii NOT NULL,
  attributes_json JSON NOT NULL,
  recorded_at DATETIME(3) NOT NULL,
  INDEX idx_dlq_time(recorded_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
CREATE TABLE IF NOT EXISTS fog_reconciliation_snapshot (
  id TINYINT PRIMARY KEY,
  run_id VARCHAR(64) NOT NULL,
  completed_at DATETIME(3) NOT NULL,
  status VARCHAR(16) NOT NULL,
  summary_json JSON NOT NULL,
  CONSTRAINT chk_reconciliation_singleton CHECK(id=1)
) ENGINE=InnoDB;
-- Keep bounded synthetic pending selection efficient without scanning real events.
SET @fog_reconcile_index_sql = (SELECT IF(COUNT(*)=0,
  'ALTER TABLE fog_ingested_events ADD INDEX idx_fog_reconcile (processing_status, simulated, ingested_at)',
  'SELECT 1') FROM information_schema.statistics
  WHERE table_schema=DATABASE() AND table_name='fog_ingested_events' AND index_name='idx_fog_reconcile');
PREPARE fog_reconcile_index_stmt FROM @fog_reconcile_index_sql;
EXECUTE fog_reconcile_index_stmt;
DEALLOCATE PREPARE fog_reconcile_index_stmt;
