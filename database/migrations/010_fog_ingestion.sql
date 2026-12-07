-- Additive Fog inbox only. Does not alter workers, attendance, payroll or migration 009.
-- MySQL 8.x. Apply explicitly to the approved database; no USE or CREATE DATABASE.
CREATE TABLE IF NOT EXISTS fog_ingested_events (
  event_id VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL PRIMARY KEY,
  source_key BINARY(32) NOT NULL,
  node_id VARCHAR(256) NOT NULL,
  branch_id VARCHAR(256) NOT NULL,
  device_id VARCHAR(256) NOT NULL,
  worker_id VARCHAR(256) NOT NULL,
  source_id VARCHAR(256) NOT NULL,
  contract_version INT NOT NULL,
  original_timestamp VARCHAR(256) NOT NULL,
  occurred_at_utc VARCHAR(24) NOT NULL,
  event_json JSON NOT NULL,
  payload_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  content_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  local_result_json JSON NULL,
  simulated BOOLEAN NOT NULL,
  receipt_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ingested_at DATETIME(3) NOT NULL,
  processing_status ENUM('pending','processed','failed','dead_letter') NOT NULL DEFAULT 'pending',
  UNIQUE KEY uk_fog_source (source_key),
  UNIQUE KEY uk_fog_receipt (receipt_id),
  INDEX idx_fog_node_time (node_id(100), ingested_at),
  INDEX idx_fog_processing (processing_status, ingested_at),
  CONSTRAINT chk_fog_contract CHECK (contract_version = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;

-- Retain every accepted event-ID alias when another download ID has the same source.
-- This prevents a previously acknowledged alias from later being reused with new data.
CREATE TABLE IF NOT EXISTS fog_event_identifiers (
  event_id VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL PRIMARY KEY,
  canonical_event_id VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL,
  CONSTRAINT fk_fog_identifier FOREIGN KEY (canonical_event_id)
    REFERENCES fog_ingested_events(event_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
