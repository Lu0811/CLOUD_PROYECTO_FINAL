-- Shared cloud login throttling survives task replacement and horizontal scaling.
CREATE TABLE IF NOT EXISTS login_rate_limits (
  key_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  failures INT UNSIGNED NOT NULL,
  reset_at DATETIME(3) NOT NULL,
  INDEX idx_login_rate_limits_reset (reset_at)
) ENGINE=InnoDB;
