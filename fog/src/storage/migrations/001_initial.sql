CREATE TABLE store_identity (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  node_id TEXT NOT NULL,
  branch_id TEXT NOT NULL
) STRICT;

CREATE TABLE events (
  event_id TEXT PRIMARY KEY NOT NULL CHECK (length(event_id) > 0),
  contract_version INTEGER NOT NULL CHECK (contract_version = 1),
  node_id TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  source_timezone TEXT NOT NULL,
  occurred_at_utc TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  local_result_json TEXT CHECK (local_result_json IS NULL OR json_valid(local_result_json)),
  created_at TEXT NOT NULL,
  UNIQUE (node_id, device_id, source_id)
) STRICT;

CREATE INDEX events_by_time ON events (occurred_at_utc, event_id);

CREATE TABLE outbox (
  event_id TEXT PRIMARY KEY NOT NULL REFERENCES events(event_id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'retry', 'accepted')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_retry_at TEXT,
  last_error TEXT,
  created_at TEXT NOT NULL,
  acknowledged_at TEXT,
  acknowledgment_json TEXT CHECK (acknowledgment_json IS NULL OR json_valid(acknowledgment_json)),
  CHECK (
    (status = 'accepted' AND acknowledged_at IS NOT NULL AND acknowledgment_json IS NOT NULL AND next_retry_at IS NULL)
    OR (status IN ('pending', 'retry') AND acknowledged_at IS NULL AND acknowledgment_json IS NULL AND next_retry_at IS NOT NULL)
  )
) STRICT;

CREATE INDEX outbox_due ON outbox (status, next_retry_at, created_at, event_id);
