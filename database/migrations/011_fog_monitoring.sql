-- Latest bounded telemetry snapshot only; no attendance or payroll changes.
CREATE TABLE IF NOT EXISTS fog_node_snapshots (
  node_id VARCHAR(256) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin PRIMARY KEY,
  observed_at DATETIME(3) NOT NULL,
  received_at DATETIME(3) NOT NULL,
  snapshot_json JSON NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_bin;
