import { createHash } from 'node:crypto'

// Store only hashed limiter keys; all tasks use the existing application database.
export function createMysqlFailureLimiter(pool, { maxFailures = 5, windowMs = 900000 } = {}) {
  const hash = key => createHash('sha256').update(key).digest('hex')
  return {
    async isBlocked(key) {
      const [rows] = await pool.execute('SELECT failures FROM login_rate_limits WHERE key_hash=? AND reset_at>UTC_TIMESTAMP(3)', [hash(key)])
      return (rows[0]?.failures || 0) >= maxFailures
    },
    async retryAfterSeconds(key) {
      const [rows] = await pool.execute('SELECT GREATEST(1,CEIL(TIMESTAMPDIFF(MICROSECOND,UTC_TIMESTAMP(3),reset_at)/1000000)) AS seconds FROM login_rate_limits WHERE key_hash=?', [hash(key)])
      return Number(rows[0]?.seconds || 1)
    },
    async registerFailure(key) {
      await pool.execute(`INSERT INTO login_rate_limits (key_hash,failures,reset_at)
        VALUES (?,1,TIMESTAMPADD(MICROSECOND,?,UTC_TIMESTAMP(3)))
        ON DUPLICATE KEY UPDATE failures=IF(reset_at<=UTC_TIMESTAMP(3),1,failures+1),
        reset_at=IF(reset_at<=UTC_TIMESTAMP(3),VALUES(reset_at),reset_at)`, [hash(key), windowMs * 1000])
      await pool.query('DELETE FROM login_rate_limits WHERE reset_at<=UTC_TIMESTAMP(3) LIMIT 100')
    },
    async reset(key) { await pool.execute('DELETE FROM login_rate_limits WHERE key_hash=?', [hash(key)]) },
    async clear() { await pool.query('DELETE FROM login_rate_limits') }
  }
}
