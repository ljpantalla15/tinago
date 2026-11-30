import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { requireRole } from '../middleware/requireRole.js';
import { AppError } from '../middleware/errorHandler.js';

export const roundsRouter = Router();
roundsRouter.use(requireAuth);

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use yyyy-mm-dd.');
const createSchema = z.object({
  name: z.string().trim().min(1).max(60),
  round_type: z.enum(['QUARTERLY', 'ANNUAL']),
  starts_on: date,
  ends_on: date,
  zone_ids: z.array(z.number().int().positive()).min(1),
}).refine((b) => b.ends_on >= b.starts_on, { path: ['ends_on'], message: 'The end date cannot be before the start date.' });

// pg reads a DATE as local midnight, so format with local parts. toISOString would shift the day.
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => (d instanceof Date ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : d);
const toJson = (r) => ({
  id: parseInt(r.id, 10),
  uuid: r.uuid,
  name: r.name,
  round_type: r.round_type,
  starts_on: iso(r.starts_on),
  ends_on: iso(r.ends_on),
  status: r.status,
  zone_ids: r.zone_ids.map((z) => parseInt(z, 10)),
  opened_by: r.opened_by == null ? null : parseInt(r.opened_by, 10),
  closed_by: r.closed_by == null ? null : parseInt(r.closed_by, 10),
  closed_at: r.closed_at ? new Date(r.closed_at).toISOString() : null,
  created_at: new Date(r.created_at).toISOString(),
});

// A BHW sees rounds that cover one of their puroks. An Admin sees all of them.
const visibleTo = (user) => (user.role === 'ADMIN' ? null : (user.zone_ids || []).map(Number));

function idParam(req) {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  if (!id.success) throw new AppError(400, 'validation_failed', 'Invalid round ID.');
  return id.data;
}

async function loadRound(req, id) {
  const { rows } = await query('SELECT * FROM visit_rounds WHERE id = $1', [id]);
  const round = rows[0];
  const zones = visibleTo(req.user);
  if (!round || (zones && !round.zone_ids.some((z) => zones.includes(Number(z))))) throw new AppError(404, 'not_found', 'Round not found.');
  return round;
}

/** GET /api/rounds?status=OPEN|CLOSED  Newest first. */
roundsRouter.get('/', async (req, res, next) => {
  try {
    const status = z.enum(['OPEN', 'CLOSED']).optional().parse(req.query.status);
    const zones = visibleTo(req.user);
    const { rows } = await query(
      `SELECT * FROM visit_rounds
        WHERE ($1::text IS NULL OR status = $1) AND ($2::bigint[] IS NULL OR zone_ids && $2::bigint[])
        ORDER BY starts_on DESC, id DESC`,
      [status ?? null, zones]
    );
    res.status(200).json({ items: rows.map(toJson) });
  } catch (err) { next(err); }
});

/** POST /api/rounds (Admin). Opens a round. One open round per purok. */
roundsRouter.post('/', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const body = createSchema.parse(req.body ?? {});
    const zoneIds = [...new Set(body.zone_ids)];
    const known = await query('SELECT id FROM zones WHERE id = ANY($1::bigint[])', [zoneIds]);
    if (known.rows.length !== zoneIds.length) throw new AppError(400, 'validation_failed', 'One of the puroks does not exist.', [{ field: 'zone_ids', issue: 'Unknown purok.' }]);
    const round = await withTransaction(req.user, async (client) => {
      const busy = await client.query("SELECT name FROM visit_rounds WHERE status = 'OPEN' AND zone_ids && $1::bigint[] LIMIT 1", [zoneIds]);
      if (busy.rows.length) throw new AppError(409, 'round_conflict', `A purok in this round is already in the open round "${busy.rows[0].name}".`);
      const ins = await client.query(
        'INSERT INTO visit_rounds (name, round_type, starts_on, ends_on, zone_ids) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [body.name, body.round_type, body.starts_on, body.ends_on, zoneIds]
      );
      return ins.rows[0];
    });
    res.status(201).json(toJson(round));
  } catch (err) { next(err); }
});

/**
 * GET /api/rounds/compare?a=<id>&b=<id> (BUILD_PLAN.md 8.8)
 * Counts of residents per age risk group per purok, round A against round B.
 * Each round is counted as of its end date (or today, if it has not ended): residents who existed then and were still active.
 * Only puroks the caller may see, and that both rounds cover, are compared.
 */
roundsRouter.get('/compare', async (req, res, next) => {
  try {
    const qp = z.object({ a: z.coerce.number().int().positive(), b: z.coerce.number().int().positive() }).parse(req.query);
    const [ra, rb] = [await loadRound(req, qp.a), await loadRound(req, qp.b)];
    const zones = visibleTo(req.user);
    const both = ra.zone_ids.map(Number).filter((z) => rb.zone_ids.map(Number).includes(z) && (!zones || zones.includes(z)));
    const countsAt = async (round) => {
      const { rows } = await query(
        `SELECT h.zone_id, age_risk_group(r.birth_date, d.as_of) AS grp, count(*)::int AS n
           FROM residents r JOIN households h ON h.id = r.household_id
           CROSS JOIN (SELECT LEAST($1::date, CURRENT_DATE) AS as_of) d
          WHERE h.zone_id = ANY($2::bigint[])
            AND r.created_at < d.as_of + 1 AND (r.deactivated_at IS NULL OR r.deactivated_at >= d.as_of + 1)
          GROUP BY 1, 2`,
        [iso(round.ends_on), both]
      );
      return new Map(rows.map((x) => [`${x.zone_id}:${x.grp}`, x.n]));
    };
    const [ca, cb] = [await countsAt(ra), await countsAt(rb)];
    const names = (await query('SELECT id, zone_name FROM zones WHERE id = ANY($1::bigint[]) ORDER BY id', [both])).rows;
    const GROUPS = ['N', 'I', 'PSAC', 'SAC', 'AD', 'A', 'SC'];
    const items = names.flatMap((z) => GROUPS.map((g) => {
      const a = ca.get(`${z.id}:${g}`) ?? 0;
      const b = cb.get(`${z.id}:${g}`) ?? 0;
      return { zone_id: parseInt(z.id, 10), zone_name: z.zone_name, age_risk_group: g, a, b, change: b - a };
    }));
    res.status(200).json({ a: toJson(ra), b: toJson(rb), groups: GROUPS, items });
  } catch (err) { next(err); }
});

roundsRouter.get('/:id', async (req, res, next) => {
  try {
    res.status(200).json(toJson(await loadRound(req, idParam(req))));
  } catch (err) { next(err); }
});

/** POST /api/rounds/:id/close (Admin). Only after the end date. Closing locks the round's visits. */
roundsRouter.post('/:id/close', requireRole('ADMIN'), async (req, res, next) => {
  try {
    const id = idParam(req);
    const closed = await withTransaction(req.user, async (client) => {
      const found = await client.query('SELECT * FROM visit_rounds WHERE id = $1 FOR UPDATE', [id]);
      const r = found.rows[0];
      if (!r) throw new AppError(404, 'not_found', 'Round not found.');
      if (r.status === 'CLOSED') throw new AppError(409, 'round_closed', 'This round is already closed.');
      const ended = await client.query('SELECT $1::date < CURRENT_DATE AS ended', [iso(r.ends_on)]);
      if (!ended.rows[0].ended) throw new AppError(409, 'round_not_ended', 'A round can be closed after its end date.');
      const upd = await client.query("UPDATE visit_rounds SET status = 'CLOSED', closed_by = app_user_id(), closed_at = now() WHERE id = $1 RETURNING *", [id]);
      return upd.rows[0];
    });
    res.status(200).json(toJson(closed));
  } catch (err) { next(err); }
});

/**
 * GET /api/rounds/:id/progress (BUILD_PLAN.md 8.7)
 * Per purok: households, To visit, Visited, Not home, Refused, Moved away, Vacant, and percent done.
 * Done means a visit with any outcome except NOT_HOME, which still needs a return trip.
 * A BHW sees only their own puroks.
 */
roundsRouter.get('/:id/progress', async (req, res, next) => {
  try {
    const round = await loadRound(req, idParam(req));
    const zones = visibleTo(req.user);
    const { rows } = await query(
      `SELECT z.id AS zone_id, z.zone_name,
              count(h.id)::int AS households,
              count(v.id) FILTER (WHERE v.outcome = 'VISITED')::int AS visited,
              count(v.id) FILTER (WHERE v.outcome = 'NOT_HOME')::int AS not_home,
              count(v.id) FILTER (WHERE v.outcome = 'REFUSED')::int AS refused,
              count(v.id) FILTER (WHERE v.outcome = 'MOVED_AWAY')::int AS moved_away,
              count(v.id) FILTER (WHERE v.outcome = 'HOUSE_VACANT')::int AS house_vacant
         FROM zones z
         LEFT JOIN households h ON h.zone_id = z.id AND h.is_active
         LEFT JOIN household_visits v ON v.household_id = h.id AND v.round_id = $1
        WHERE z.id = ANY($2::bigint[]) AND ($3::bigint[] IS NULL OR z.id = ANY($3::bigint[]))
        GROUP BY z.id, z.zone_name ORDER BY z.id`,
      [round.id, round.zone_ids, zones]
    );
    const pct = (done, total) => (total === 0 ? 0 : Math.round((done / total) * 100));
    const puroks = rows.map((r) => {
      const done = r.visited + r.refused + r.moved_away + r.house_vacant;
      return { zone_id: parseInt(r.zone_id, 10), zone_name: r.zone_name, households: r.households, to_visit: r.households - done - r.not_home,
        visited: r.visited, not_home: r.not_home, refused: r.refused, moved_away: r.moved_away, house_vacant: r.house_vacant, percent_done: pct(done, r.households) };
    });
    const sum = (k) => puroks.reduce((n, p) => n + p[k], 0);
    const total = { households: sum('households'), to_visit: sum('to_visit'), visited: sum('visited'), not_home: sum('not_home'), refused: sum('refused'), moved_away: sum('moved_away'), house_vacant: sum('house_vacant') };
    total.percent_done = pct(total.visited + total.refused + total.moved_away + total.house_vacant, total.households);
    res.status(200).json({ round: toJson(round), puroks, total });
  } catch (err) { next(err); }
});

/**
 * GET /api/rounds/:id/changes (BUILD_PLAN.md 8.7)
 * What changed in the round's dates, per purok: new members, deaths, moved out, new pregnancies, new PWD, new seniors.
 * It prints on one page for the barangay report.
 */
roundsRouter.get('/:id/changes', async (req, res, next) => {
  try {
    const round = await loadRound(req, idParam(req));
    const zones = visibleTo(req.user);
    const scope = round.zone_ids.map(Number).filter((z) => !zones || zones.includes(z));
    const [from, to] = [iso(round.starts_on), iso(round.ends_on)];
    const people = await query(
      `SELECT z.id AS zone_id, z.zone_name,
              count(r.id) FILTER (WHERE r.created_at >= $1::date AND r.created_at < $2::date + 1)::int AS new_members,
              count(r.id) FILTER (WHERE r.deactivation_reason = 'DECEASED' AND r.deactivated_at >= $1::date AND r.deactivated_at < $2::date + 1)::int AS deaths,
              count(r.id) FILTER (WHERE r.deactivation_reason = 'MOVED_OUT_BRGY' AND r.deactivated_at >= $1::date AND r.deactivated_at < $2::date + 1)::int AS moved_out,
              count(r.id) FILTER (WHERE r.is_active AND r.birth_date + interval '60 years' >= $1::date AND r.birth_date + interval '60 years' < $2::date + 1)::int AS new_seniors
         FROM zones z
         LEFT JOIN households h ON h.zone_id = z.id
         LEFT JOIN residents r ON r.household_id = h.id
        WHERE z.id = ANY($3::bigint[]) GROUP BY z.id, z.zone_name ORDER BY z.id`,
      [from, to, scope]
    );
    // Pregnancy and PWD are read from the change log: a resident counts when the flag turned on inside the dates.
    const flags = await query(
      `SELECT h.zone_id,
              count(DISTINCT cl.record_id) FILTER (WHERE (cl.new_data ->> 'is_pregnant')::boolean AND (cl.action = 'CREATE' OR NOT COALESCE((cl.old_data ->> 'is_pregnant')::boolean, false)))::int AS new_pregnancies,
              count(DISTINCT cl.record_id) FILTER (WHERE (cl.new_data ->> 'is_pwd')::boolean AND (cl.action = 'CREATE' OR NOT COALESCE((cl.old_data ->> 'is_pwd')::boolean, false)))::int AS new_pwd
         FROM change_log cl
         JOIN residents r ON r.id = cl.record_id JOIN households h ON h.id = r.household_id
        WHERE cl.table_name = 'residents' AND cl.changed_at >= $1::date AND cl.changed_at < $2::date + 1 AND h.zone_id = ANY($3::bigint[])
        GROUP BY h.zone_id`,
      [from, to, scope]
    );
    const byZone = new Map(flags.rows.map((f) => [String(f.zone_id), f]));
    const puroks = people.rows.map((p) => ({
      zone_id: parseInt(p.zone_id, 10), zone_name: p.zone_name, new_members: p.new_members, deaths: p.deaths, moved_out: p.moved_out,
      new_pregnancies: byZone.get(String(p.zone_id))?.new_pregnancies ?? 0, new_pwd: byZone.get(String(p.zone_id))?.new_pwd ?? 0, new_seniors: p.new_seniors,
    }));
    const KEYS = ['new_members', 'deaths', 'moved_out', 'new_pregnancies', 'new_pwd', 'new_seniors'];
    const total = Object.fromEntries(KEYS.map((k) => [k, puroks.reduce((n, p) => n + p[k], 0)]));
    res.status(200).json({ round: toJson(round), puroks, total });
  } catch (err) { next(err); }
});
