import rateLimit from 'express-rate-limit';
import { query } from './db.js';
import { config } from './config.js';

// Rate limiting that works when several copies of the API run at once (BUILD_PLAN.md 11.13).
// 'pg'     counts in the rate_limits table, so every copy shares one count. This is the production default.
// 'memory' counts inside one process. It is the default for tests and local work, where one copy runs.
// Set RATE_LIMIT_STORE=pg or memory to choose.

/** An express-rate-limit store that keeps its counts in PostgreSQL. One atomic statement per hit. */
export class PgRateLimitStore {
  /** @param {string} prefix keeps limiters apart in one table, for example 'login:' */
  constructor(prefix, { run = query } = {}) {
    this.prefix = prefix;
    this.run = run;
    this.localKeys = false; // counts are shared between copies of the API
  }

  init(options) {
    this.windowMs = options.windowMs;
  }

  async increment(key) {
    const { rows } = await this.run(
      `INSERT INTO rate_limits (key, hits, reset_at) VALUES ($1, 1, now() + make_interval(secs => $2::double precision))
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.hits + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at <= now() THEN now() + make_interval(secs => $2::double precision) ELSE rate_limits.reset_at END
       RETURNING hits, reset_at`,
      [this.prefix + key, this.windowMs / 1000]
    );
    // Expired rows are removed on about one hit in a hundred. No timer is needed, and the table stays small.
    if (Math.random() < 0.01) this.run('DELETE FROM rate_limits WHERE reset_at < now() - interval \'1 hour\'').catch(() => {});
    return { totalHits: rows[0].hits, resetTime: new Date(rows[0].reset_at) };
  }

  async decrement(key) {
    await this.run('UPDATE rate_limits SET hits = GREATEST(hits - 1, 0) WHERE key = $1', [this.prefix + key]);
  }

  async resetKey(key) {
    await this.run('DELETE FROM rate_limits WHERE key = $1', [this.prefix + key]);
  }
}

/**
 * A limiter with the project's JSON error. `name` is the key prefix. `store` overrides the configured store (tests use it).
 * If the counter cannot be reached the request is let through and the problem is logged: the login itself needs the same database.
 */
export function createLimiter({ name, windowMs, max, message, skip, keyGenerator, store = config.rateLimitStore }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    ...(store === 'pg' ? { store: new PgRateLimitStore(`${name}:`), passOnStoreError: true } : {}),
    handler: (req, res) => {
      res.status(429).json({ error: { code: 'rate_limited', message } });
    },
    ...(skip ? { skip } : {}),
  });
}
