import { Router } from 'express';
import { LOOKUPS, MASTERLIST_CATEGORIES } from '@bhc/shared';
import { query } from '../db.js';
import { requireAuth } from '../middleware/auth.js';

export const lookupsRouter = Router();

/**
 * GET /api/lookups
 * Every code list in one call, for the phone's offline cache (BUILD_PLAN.md 12).
 * Lists come from packages/shared, so the API, the web app, and the printed legends agree.
 * Zones come from the database. Any signed-in user may read them.
 */
lookupsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const zones = await query('SELECT id, zone_name AS name, description FROM zones ORDER BY id');
    res.status(200).json({
      ...LOOKUPS,
      masterlist_categories: MASTERLIST_CATEGORIES,
      zones: zones.rows.map((z) => ({ id: parseInt(z.id, 10), name: z.name, description: z.description })),
    });
  } catch (err) {
    next(err);
  }
});
