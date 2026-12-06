-- Additive; apply only after migration 010. Never creates business attendance.
CREATE TABLE IF NOT EXISTS fog_processing_results (
  event_id VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin PRIMARY KEY,
  rule_version VARCHAR(64) NOT NULL,
  outcome ENUM('processed','failed') NOT NULL,
  result_json JSON NOT NULL,
  processed_at DATETIME(3) NOT NULL,
  CONSTRAINT fk_fog_result FOREIGN KEY (event_id) REFERENCES fog_ingested_events(event_id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
