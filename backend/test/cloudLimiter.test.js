import { resetTestDatabase, testConnection } from './helpers/testEnv.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMysqlFailureLimiter } from '../src/middleware/mysqlFailureLimiter.js'

test('cloud login limits are shared, atomic, persistent and expire', async () => {
  await resetTestDatabase()
  const conn = await testConnection()
  try {
    const first = createMysqlFailureLimiter(conn)
    const second = createMysqlFailureLimiter(conn)
    await Promise.all(Array.from({ length: 5 }, () => first.registerFailure('synthetic-user')))
    assert.equal(await second.isBlocked('synthetic-user'), true)
    assert.ok(await second.retryAfterSeconds('synthetic-user') > 0)
    assert.equal(await createMysqlFailureLimiter(conn).isBlocked('synthetic-user'), true)
    await conn.query('UPDATE login_rate_limits SET reset_at=TIMESTAMPADD(SECOND,-1,UTC_TIMESTAMP(3))')
    assert.equal(await second.isBlocked('synthetic-user'), false)
    await second.registerFailure('synthetic-user')
    const [rows] = await conn.query('SELECT failures FROM login_rate_limits')
    assert.equal(rows[0].failures, 1)
    await second.reset('synthetic-user')
    assert.equal(await first.isBlocked('synthetic-user'), false)
  } finally { await conn.end() }
})
