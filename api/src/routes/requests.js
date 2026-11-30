import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/requireRole.js';
import { AppError } from '../middleware/errorHandler.js';

// Data subject requests (BUILD_PLAN.md 13.5): a log of residents asking to see, correct, or remove their data.
// A removal request also deactivates the resident with the reason "Data subject request". Nothing is deleted.
export const requestsRouter = Router();
requestsRouter.use(requireAuth);

export const REMOVAL_REASON = 'Data subject request';

const createSchema = z.object({
  resident_uuid: z.string().uuid(),
  kind: z.enum(['ACCESS', 'CORRECT', 'REMOVE']),
  requester_name: z.string().trim().min(1, 'Say who is asking.').max(150),
  details: z.string().trim().max(1000).nullable().optional(),
}).strict();

const finishSchema = z.object({ outcome: z.string().trim().min(1, 'Write what was done.').max(1000) }).strict();

const iso = (d) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : d);
const toJson = (r) => ({
  uuid: r.uuid,
  kind: r.kind,
  status: r.status,
  requester_name: r.requester_name,
  details: r.details,
  outcome: r.outcome,
  received_on: iso(r.received_on),
  handled_at: r.handled_at ? new Date(r.handled_at).toISOString() : null,
  resident: { id: parseInt(r.resident_id, 10), uuid: r.resident_uuid, last_name: r.last_name, first_name: r.first_name, household_no: r.household_no, is_active: r.resident_active },
});

const SELECT = `SELECT q.*, r.uuid AS resident_uuid, r.last_name, r.first_name, r.is_active AS resident_active, h.household_no, h.zone_id
                  FROM data_requests q JOIN residents r ON r.id = q.resident_id JOIN households h ON h.id = r.household_id`;
const zonesOf = (user) => (user.role === 'ADMIN' ? null : (user.zone_ids || []).map(Number));

/** GET /api/requests?status=OPEN|DONE. A BHW sees requests about residents in their puroks. An Admin sees all (read only). */
requestsRouter.get('/', requireRole('BHW', 'ADMIN'), async (req, res, next) => {
  try {
    const status = z.enum(['OPEN', 'DONE']).optional().parse(req.query.status);
    const { rows } = await query(
      `${SELECT} WHERE ($1::text IS NULL OR q.status = $1) AND ($2::bigint[] IS NULL OR h.zone_id = ANY($2::bigint[])) ORDER BY q.status DESC, q.received_on DESC, q.id DESC`,
      [status ?? null, zonesOf(req.user)]
    );
    res.status(200).json({ items: rows.map(toJson), total: rows.length });
  } catch (err) { next(err); }
});

/** POST /api/requests (BHW). A REMOVE request deactivates the resident in the same transaction. */
requestsRouter.post('/', requireRole('BHW'), async (req, res, next) => {
  try {
    const body = createSchema.parse(req.body ?? {});
    const made = await withTransaction(req.user, async (client) => {
      const found = await client.query(
        'SELECT r.id, r.is_active, h.zone_id FROM residents r JOIN households h ON h.id = r.household_id WHERE r.uuid = $1 FOR UPDATE OF r', [body.resident_uuid]
      );
      const resident = found.rows[0];
      if (!resident || !(req.user.zone_ids || []).map(Number).includes(Number(resident.zone_id))) throw new AppError(404, 'not_found', 'Resident not found.');
      const ins = await client.query(
        'INSERT INTO data_requests (resident_id, kind, requester_name, details) VALUES ($1, $2, $3, $4) RETURNING id',
        [resident.id, body.kind, body.requester_name, body.details || null]
      );
      if (body.kind === 'REMOVE' && resident.is_active) {
        await client.query('UPDATE residents SET is_active = false, deactivation_reason = $2 WHERE id = $1', [resident.id, REMOVAL_REASON]);
      }
      if (body.kind === 'REMOVE') {
        await client.query("UPDATE data_requests SET status = 'DONE', handled_at = now(), handled_by = $2, outcome = 'Resident deactivated. The record is kept as inactive.' WHERE id = $1", [ins.rows[0].id, req.user.id]);
      }
      return (await client.query(`${SELECT} WHERE q.id = $1`, [ins.rows[0].id])).rows[0];
    });
    res.status(201).json(toJson(made));
  } catch (err) { next(err); }
});

/** PATCH /api/requests/:uuid (BHW). Marks an open request done and records what was done. */
requestsRouter.patch('/:uuid', requireRole('BHW'), async (req, res, next) => {
  try {
    const uuid = z.string().uuid().safeParse(req.params.uuid);
    if (!uuid.success) throw new AppError(400, 'validation_failed', 'Invalid request ID.');
    const body = finishSchema.parse(req.body ?? {});
    const done = await withTransaction(req.user, async (client) => {
      const found = await client.query(`${SELECT} WHERE q.uuid = $1 FOR UPDATE OF q`, [uuid.data]);
      const row = found.rows[0];
      if (!row || !(req.user.zone_ids || []).map(Number).includes(Number(row.zone_id))) throw new AppError(404, 'not_found', 'Request not found.');
      if (row.status === 'DONE') throw new AppError(409, 'already_done', 'This request is already done.');
      await client.query("UPDATE data_requests SET status = 'DONE', outcome = $2, handled_at = now(), handled_by = $3 WHERE id = $1", [row.id, body.outcome, req.user.id]);
      return (await client.query(`${SELECT} WHERE q.id = $1`, [row.id])).rows[0];
    });
    res.status(200).json(toJson(done));
  } catch (err) { next(err); }
});
