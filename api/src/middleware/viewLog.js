import { query } from '../db.js';

// VIEW log (BUILD_PLAN.md 13.2): every time an Admin looks at resident records, one VIEW row per record lands in change_log.
// The log is written BEFORE the data leaves the server. If it cannot be written, the Admin gets an error, not the data.

/** Resident ids found in a response body: any object with an id, a last_name, and a first_name. */
export function residentIdsIn(body) {
  const ids = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (v && typeof v === 'object') {
      if ('last_name' in v && 'first_name' in v) {
        const id = Number(v.resident_id ?? v.id);
        if (Number.isInteger(id) && id > 0) ids.add(id);
      }
      Object.values(v).forEach(walk);
    }
  };
  walk(body);
  return [...ids];
}

/** Resident ids for pages that show no names, such as /api/residents/:id/history. */
const HISTORY_RE = /^\/api\/residents\/(\d+)\/history\/?$/;

export async function logResidentViews(userId, ids) {
  if (!ids.length) return 0;
  const { rows } = await query('SELECT log_view($1, $2::bigint[], $3) AS n', ['residents', ids, userId]);
  return rows[0].n;
}

/** Mounted on /api. Wraps res.json for Admin GET requests only. */
export function adminViewLog(req, res, next) {
  if (req.method !== 'GET') return next();
  const original = res.json.bind(res);
  res.json = (body) => {
    if (req.user?.role !== 'ADMIN' || res.statusCode !== 200) return original(body);
    const ids = new Set(residentIdsIn(body));
    const hist = HISTORY_RE.exec(req.baseUrl + req.path);
    if (hist) ids.add(Number(hist[1]));
    logResidentViews(req.user.id, [...ids]).then(() => original(body)).catch(next);
    return res;
  };
  return next();
}
