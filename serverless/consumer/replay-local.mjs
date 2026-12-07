import mysql from 'mysql2/promise'
import { replayPending } from './replay.mjs'
const [nodeFlag,nodeId,limitFlag,limitText] = process.argv.slice(2)
if (process.env.NODE_ENV !== 'test' || process.env.DATABASE_URL || !process.env.FOG_CONSUMER_TEST_PASSWORD ||
    nodeFlag !== '--node-id' || !nodeId || limitFlag !== '--limit' || process.argv.length !== 6) throw new Error('Explicit isolated local replay configuration required')
const pool = mysql.createPool({ host:'127.0.0.1', port:33061, user:'fog_test', password:process.env.FOG_CONSUMER_TEST_PASSWORD, database:'fog_processing_test', connectionLimit:1 })
try { console.log(JSON.stringify({ processed:await replayPending({pool,nodeId,limit:Number(limitText),marker:process.env.FOG_CONSUMER_TEST_MARKER}) })) }
finally { await pool.end() }
