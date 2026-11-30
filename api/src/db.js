import pg from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { config } from './config.js';

const { Pool } = pg;

// Neon-ready settings (BUILD_PLAN.md 11.7):
//   - DATABASE_URL is the pooled string (host with -pooler) and carries sslmode=require. The driver reads both from the URL.
//   - A cold Neon database can take several seconds to wake, so a connection gets 10 s, and a failed first connection is tried once more.
//   - Neon's pooler runs PgBouncer in transaction mode. This file uses no session-level SET and no named prepared statements.
//     The audit user is set with a transaction-local set_config() inside withTransaction().
//   - On Vercel (BUILD_PLAN.md 11.13) each function copy keeps at most 3 connections and lets idle ones go after 5 s.
const onVercel = Boolean(process.env.VERCEL);
export const poolOptions = {
  connectionString: config.databaseUrl,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: onVercel ? 5000 : 30000,
  max: Number(process.env.PG_POOL_MAX || (onVercel ? 3 : 10)),
};

export const pool = new Pool(poolOptions);
// Lets Vercel close idle connections before the function sleeps. Does nothing anywhere else.
if (onVercel) attachDatabasePool(pool);

// An idle connection that the server closes (a restart, a Neon scale-to-zero) emits 'error'. Without a listener Node would exit.
// The pool drops that connection and opens a new one on the next request.
pool.on('error', (err) => {
  console.warn(`[db] An idle connection was closed (${err.code || err.message}). The pool will open a new one.`);
});

/** Errors that mean "could not reach the database", as opposed to "the database refused the statement". */
export function isConnectionError(err) {
  if (!err) return false;
  if (['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN', 'EPIPE'].includes(err.code)) return true;
  if (typeof err.code === 'string' && (err.code.startsWith('08') || ['57P01', '57P02', '57P03'].includes(err.code))) return true;
  return /timeout exceeded when trying to connect|Connection terminated|server closed the connection|ECONNREFUSED/i.test(err.message || '');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const RETRY_DELAY_MS = Number(process.env.PG_RETRY_DELAY_MS || 750);

/** Gets a connection. If that fails because the database is unreachable, it waits a moment and tries once more. */
export async function connect() {
  try {
    return await pool.connect();
  } catch (err) {
    if (!isConnectionError(err)) throw err;
    await sleep(RETRY_DELAY_MS);
    return pool.connect();
  }
}

/**
 * Execute a parameterized query against the pool.
 * Only getting the connection is retried. A statement that already started is never repeated, so a write cannot run twice.
 */
export async function query(text, params) {
  const client = await connect();
  try {
    return await client.query(text, params);
  } finally {
    client.release();
  }
}

/** The health check may repeat itself: a SELECT 1 changes nothing. */
export async function checkDatabase() {
  try {
    await query('SELECT 1');
  } catch (err) {
    if (!isConnectionError(err)) throw err;
    await sleep(RETRY_DELAY_MS);
    await query('SELECT 1');
  }
}

/**
 * Run operations within a transaction, setting the current user audit context.
 *
 * @param {object} user - User object with id property (or null/anonymous)
 * @param {function(pg.PoolClient): Promise<any>} fn - Transaction callback
 */
export async function withTransaction(user, fn) {
  const client = await connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    const userId = user && user.id != null ? String(user.id) : '';
    await client.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    broken = isConnectionError(e);
    try { await client.query('ROLLBACK'); } catch { broken = true; /* the connection is gone, so there is nothing to roll back */ }
    throw e;
  } finally {
    client.release(broken); // true throws the connection away instead of putting it back in the pool
  }
}
