import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createLimiter } from '../rateLimit.js';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { loginRequestSchema, changePasswordSchema } from '../schemas/auth.js';

export const authRouter = Router();

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

// Rate limiting on login attempts: 10 per IP in 15 minutes. The count is shared between copies of the API (src/rateLimit.js).
const loginLimiter = createLimiter({
  name: 'login',
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many login attempts. Please try again later.',
  skip: () => process.env.NODE_ENV === 'test',
});

/**
 * POST /api/auth/login
 * Public endpoint. Checks credentials, creates a server-side session, and returns a JWT.
 */
authRouter.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { username, password } = loginRequestSchema.parse(req.body);

    const userRes = await query(
      `SELECT id, username, password_hash, full_name, role, is_active,
              last_login_at, created_at, updated_at, tour_seen_at
         FROM users
        WHERE username = $1`,
      [username]
    );

    if (userRes.rows.length === 0) {
      throw new AppError(401, 'invalid_credentials', 'Invalid username or password.');
    }

    const user = userRes.rows[0];

    // Deactivated users cannot log in (same 401 response per conventions)
    if (!user.is_active) {
      throw new AppError(401, 'invalid_credentials', 'Invalid username or password.');
    }

    // A locked account refuses every attempt, even the right password, until the lock ends (BUILD_PLAN.md 13.2).
    const lock = (await query('SELECT locked_until, GREATEST(0, CEIL(EXTRACT(EPOCH FROM (locked_until - now())) / 60))::int AS minutes FROM login_lockouts WHERE user_id = $1 AND locked_until > now()', [user.id])).rows[0];
    if (lock) {
      throw new AppError(423, 'account_locked', `Too many wrong passwords. This account is locked. Try again in ${lock.minutes} ${lock.minutes === 1 ? 'minute' : 'minutes'}.`);
    }

    // Verify password hash
    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      // One atomic upsert. The 5th wrong password locks for 15 minutes. A lock that has ended starts the count again.
      const failed = (await query(
        `INSERT INTO login_lockouts (user_id, failed_count) VALUES ($1, 1)
         ON CONFLICT (user_id) DO UPDATE SET
           failed_count = CASE WHEN login_lockouts.locked_until IS NOT NULL AND login_lockouts.locked_until <= now() THEN 1 ELSE login_lockouts.failed_count + 1 END,
           locked_until = CASE WHEN (CASE WHEN login_lockouts.locked_until IS NOT NULL AND login_lockouts.locked_until <= now() THEN 1 ELSE login_lockouts.failed_count + 1 END) >= $2
                               THEN now() + make_interval(mins => $3) ELSE NULL END,
           updated_at = now()
         RETURNING failed_count, locked_until`,
        [user.id, MAX_FAILED_LOGINS, LOCK_MINUTES]
      )).rows[0];
      if (failed.locked_until) {
        throw new AppError(423, 'account_locked', `Too many wrong passwords. This account is locked for ${LOCK_MINUTES} minutes.`);
      }
      throw new AppError(401, 'invalid_credentials', 'Invalid username or password.');
    }
    await query('UPDATE login_lockouts SET failed_count = 0, locked_until = NULL, updated_at = now() WHERE user_id = $1 AND failed_count <> 0', [user.id]);

    // Create session in auth_sessions
    const expiresAt = new Date(Date.now() + config.sessionHours * 3600 * 1000);
    const sessionRes = await query(
      `INSERT INTO auth_sessions (user_id, expires_at)
       VALUES ($1, $2)
       RETURNING id, issued_at, expires_at`,
      [user.id, expiresAt]
    );
    const session = sessionRes.rows[0];

    // Stamp last_login_at
    await query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);

    // Retrieve zone assignments for BHW accounts
    let zoneIds = undefined;
    if (user.role === 'BHW') {
      const zoneRes = await query(
        'SELECT zone_id FROM user_zone_assignments WHERE user_id = $1 ORDER BY zone_id',
        [user.id]
      );
      zoneIds = zoneRes.rows.map((r) => parseInt(r.zone_id, 10));
    }

    // Sign JWT with jti = sessionId, sub = user.id
    const token = jwt.sign(
      {
        sub: String(user.id),
        jti: session.id,
        role: user.role,
        username: user.username,
      },
      config.jwtSecret,
      { expiresIn: `${config.sessionHours}h` }
    );

    const userResponse = {
      id: parseInt(user.id, 10),
      username: user.username,
      full_name: user.full_name,
      role: user.role,
      is_active: user.is_active,
      ...(user.role === 'BHW' ? { zone_ids: zoneIds } : {}),
      tour_seen_at: user.tour_seen_at ? new Date(user.tour_seen_at).toISOString() : null,
      last_login_at: user.last_login_at ? new Date(user.last_login_at).toISOString() : null,
      created_at: new Date(user.created_at).toISOString(),
      updated_at: new Date(user.updated_at).toISOString(),
    };

    return res.status(200).json({
      token,
      token_type: 'Bearer',
      expires_at: expiresAt.toISOString(),
      user: userResponse,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/auth/logout
 * Protected endpoint. Revokes the session so the token stops working.
 */
authRouter.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await query(
      'UPDATE auth_sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL',
      [req.sessionId]
    );

    return res.status(200).json({
      message: 'Session ended.',
    });
  } catch (err) {
    next(err);
  }
});

// Wrong current passwords count like failed logins, so this cannot be used to guess.
const passwordLimiter = createLimiter({
  name: 'password',
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many password change attempts. Please try again later.',
  skip: () => process.env.NODE_ENV === 'test',
});

/**
 * POST /api/auth/password
 * Any signed-in user changes their own password. The current password must be
 * correct. Other sessions of this user are revoked; the current one stays.
 * A wrong current password is a 400 (not 401) so the caller is not signed out.
 */
authRouter.post('/password', requireAuth, passwordLimiter, async (req, res, next) => {
  try {
    const { current_password, new_password } = changePasswordSchema.parse(req.body);

    const userRes = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    if (userRes.rows.length === 0) {
      throw new AppError(401, 'unauthenticated', 'Session not found.');
    }

    const matches = await bcrypt.compare(current_password, userRes.rows[0].password_hash);
    if (!matches) {
      throw new AppError(400, 'validation_failed', 'Validation failed.', [
        { field: 'current_password', issue: 'Current password is incorrect' },
      ]);
    }

    const passwordHash = await bcrypt.hash(new_password, 10);

    const revoked = await withTransaction(req.user, async (client) => {
      await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, req.user.id]);
      const r = await client.query(
        `UPDATE auth_sessions SET revoked_at = now()
          WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
        [req.user.id, req.sessionId]
      );
      return r.rowCount;
    });

    return res.status(200).json({
      message: 'Password changed.',
      other_sessions_revoked: revoked,
    });
  } catch (err) {
    next(err);
  }
});
