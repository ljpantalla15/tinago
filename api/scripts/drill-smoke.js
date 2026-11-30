// API smoke check for the restore drill (BUILD_PLAN.md 11.10). DATABASE_URL points at the RESTORED copy.
// Starts the real app on a free port and checks: health through the production guard, a login answer that proves the bhc_api role can read users,
// the API role cannot delete residents, and the row counts. Prints counts only, never names or any record.
import http from 'node:http';
import { app } from '../src/app.js';
import { pool, query } from '../src/db.js';

const server = http.createServer(app);
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
let failed = 0;
const check = (ok, text) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`); if (!ok) failed += 1; };

try {
  const health = await fetch(`${base}/api/health`);
  check(health.status === 200, `GET /api/health answers ${health.status}`);

  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'no.such.user', password: 'not-a-real-password-1' }) });
  check(login.status === 401, `login answers ${login.status} for an unknown user (the users table is readable)`);

  const roles = (await query("SELECT count(*)::int AS n FROM users WHERE role = 'ADMIN' AND is_active")).rows[0].n;
  check(roles >= 1, `${roles} active Admin account(s)`);

  const zones = (await query('SELECT count(*)::int AS n FROM zones')).rows[0].n;
  check(zones >= 1, `${zones} purok(s)`);

  await query('DELETE FROM residents WHERE false').then(() => check(false, 'the API role could delete residents'), (e) => check(e.code === '42501', 'the API role cannot delete residents'));

  const counts = (await query(`SELECT (SELECT count(*) FROM households)::int AS households, (SELECT count(*) FROM residents)::int AS residents,
    (SELECT count(*) FROM household_visits)::int AS visits, (SELECT count(*) FROM change_log)::int AS change_log`)).rows[0];
  console.log(`counts: ${JSON.stringify(counts)}`);
} catch (err) {
  check(false, `unexpected error: ${err.message}`);
} finally {
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
}
process.exit(failed ? 1 : 0);
