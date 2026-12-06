-- Extend delivery control without rewriting immutable events or the original outbox.
CREATE TABLE outbox_delivery (
  event_id TEXT PRIMARY KEY NOT NULL REFERENCES outbox(event_id) ON DELETE RESTRICT,
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active','blocked','rejected')),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  lease_owner TEXT,
  lease_until TEXT,
  last_code TEXT,
  updated_at TEXT NOT NULL,
  CHECK ((lease_owner IS NULL AND lease_until IS NULL) OR (lease_owner IS NOT NULL AND lease_until IS NOT NULL))
) STRICT;
INSERT INTO outbox_delivery (event_id, updated_at) SELECT event_id, created_at FROM outbox;
CREATE TRIGGER create_delivery_control AFTER INSERT ON outbox BEGIN
  INSERT INTO outbox_delivery (event_id, updated_at) VALUES (NEW.event_id, NEW.created_at);
END;
CREATE INDEX delivery_leases ON outbox_delivery (state, lease_until);
