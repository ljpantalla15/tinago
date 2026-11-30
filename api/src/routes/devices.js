import { Router } from 'express';
import { z } from 'zod';
import { withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/requireRole.js';
import { AppError } from '../middleware/errorHandler.js';

export const devicesRouter = Router();

const registerSchema = z.object({
  id: z.string().uuid().optional(),
  label: z.string().trim().max(100).optional(),
});

const toJson = (d) => ({
  id: d.id,
  user_id: parseInt(d.user_id, 10),
  label: d.label,
  last_seen_at: d.last_seen_at ? new Date(d.last_seen_at).toISOString() : null,
  revoked_at: d.revoked_at ? new Date(d.revoked_at).toISOString() : null,
  created_at: new Date(d.created_at).toISOString(),
});

/**
 * POST /api/devices
 * Register this phone on first login (BHW). The phone may send its own id, so a retry
 * returns the same device instead of making a second one. A revoked device is refused.
 */
devicesRouter.post('/', requireAuth, requireRole('BHW'), async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body ?? {});
    const device = await withTransaction(req.user, async (client) => {
      if (body.id) {
        const found = await client.query('SELECT * FROM devices WHERE id = $1', [body.id]);
        if (found.rows.length > 0) {
          const d = found.rows[0];
          if (String(d.user_id) !== String(req.user.id)) throw new AppError(403, 'forbidden', 'This device belongs to another account.');
          if (d.revoked_at) throw new AppError(403, 'device_revoked', 'This device was revoked. Ask an Admin.');
          const upd = await client.query('UPDATE devices SET last_seen_at = now() WHERE id = $1 RETURNING *', [d.id]);
          return { row: upd.rows[0], created: false };
        }
      }
      const ins = await client.query(
        `INSERT INTO devices (id, user_id, label, last_seen_at)
         VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3, now()) RETURNING *`,
        [body.id ?? null, req.user.id, body.label ?? '']
      );
      return { row: ins.rows[0], created: true };
    });
    res.status(device.created ? 201 : 200).json(toJson(device.row));
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/devices/:id (Admin)
 * Revoke a lost or stolen device. Sets revoked_at and keeps the row. The phone wipes itself on next contact.
 * Revoking twice is fine and keeps the first time.
 */
devicesRouter.delete('/:id', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw new AppError(400, 'validation_failed', 'Invalid device ID.');
    const device = await withTransaction(req.user, async (client) => {
      const upd = await client.query('UPDATE devices SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1 RETURNING *', [id.data]);
      return upd.rows[0];
    });
    if (!device) throw new AppError(404, 'not_found', 'Device not found.');
    res.status(200).json(toJson(device));
  } catch (err) {
    next(err);
  }
});

