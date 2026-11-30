import { Router } from 'express';
import { withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

export const meRouter = Router();

/**
 * PATCH /api/me/tour
 * The signed-in user says they have seen the first-run tour. Sets the time once; later calls keep the first time.
 * It only ever changes the caller's own row. It is a user setting, not resident data (BUILD_PLAN.md 5.13).
 */
meRouter.patch('/tour', requireAuth, async (req, res, next) => {
  try {
    const row = await withTransaction(req.user, async (client) => (await client.query(
      'UPDATE users SET tour_seen_at = COALESCE(tour_seen_at, now()) WHERE id = $1 RETURNING tour_seen_at',
      [req.user.id]
    )).rows[0]);
    return res.status(200).json({ tour_seen_at: new Date(row.tour_seen_at).toISOString() });
  } catch (err) {
    next(err);
  }
});
