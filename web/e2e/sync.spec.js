import { test, expect } from '@playwright/test';
import { passGate } from './helpers.js';

// Offline encode, then sync (BUILD_PLAN.md 7.4, 7.6, acceptance steps 2 to 9). The API is mocked.
// The PIN screen arrives with T23, so the spec unlocks the local database through the test hook.
async function setup(page) {
  await page.addInitScript(() => {
    sessionStorage.setItem('bhc_token', 't');
    sessionStorage.setItem('bhc_user', JSON.stringify({ id: 2, username: 'bhw1', full_name: 'Demo BHW One', role: 'BHW', zone_ids: [1] }));
    localStorage.setItem('bhc.privacy.ack.2', '1');
    localStorage.setItem('bhc.tour.seen.2', '1');
    localStorage.setItem('bhc.e2e', '1');
  });
  const pushes = [];
  await page.route('**/api/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/devices') return json({ id: req.postDataJSON().id });
    if (url.pathname === '/api/lookups') return json({ education_levels: [{ code: 'HG' }] });
    if (url.pathname === '/api/sync/push') {
      const body = req.postDataJSON();
      pushes.push(body);
      return json({ results: body.ops.map((o) => ({ op_id: o.op_id, status: 'applied', row_version: 1, ...(o.entity === 'household' ? { household_no: '202611-BHCT-00042' } : {}) })) });
    }
    if (url.pathname === '/api/sync/pull') return json({ cursor: 7, has_more: false, households: [], residents: [] });
    return json({ items: [], total: 0 });
  });
  return pushes;
}

const member = (first, rel) => ({ last_name: 'Cruz', first_name: first, relation_to_head: rel, birth_date: '1990-01-01', sex: 'F', civil_status_code: 'M', education_code: 'HG', medical_conditions: [] });

test('encode offline, see the waiting count, then sync when the connection returns', async ({ page, context }) => {
  const pushes = await setup(page);
  await page.goto('/me');
  await passGate(page);
  const badge = page.locator('[data-sync-badge]');

  await context.setOffline(true);
  await expect(badge).toHaveAttribute('data-sync-badge', 'offline');
  await page.evaluate(() => window.__bhc.setup('123456'));
  await page.evaluate(() => window.__bhc.encode(
    { zone_id: 1, date_of_visit: '2026-11-30', address_line: 'River St.' },
    [{ last_name: 'Cruz', first_name: 'Ana', relation_to_head: 'HEAD', birth_date: '1990-01-01', sex: 'F', civil_status_code: 'M', education_code: 'HG', medical_conditions: [] }],
  ));

  // Saved on phone: label, state, and the count in the header
  const local = await page.evaluate(async () => (await window.__bhc.store.listHouseholds()).map((h) => [h.household_no, h.sync_state]));
  expect(local).toHaveLength(1);
  expect(local[0][0]).toMatch(/^PENDING-[0-9a-f]{8}$/);
  expect(local[0][1]).toBe('saved');
  await expect(page.locator('[data-pending-count]')).toHaveText('2');
  await expect(page.locator('[data-sync-status]')).toContainText('Offline');
  expect(pushes).toHaveLength(0);

  // Back online: the online event starts a sync
  await context.setOffline(false);
  await expect(page.locator('[data-pending-count]')).toHaveText('0', { timeout: 10000 });
  await expect(badge).toHaveAttribute('data-sync-badge', 'online');
  expect(pushes).toHaveLength(1);
  expect(pushes[0].ops.map((o) => `${o.entity}:${o.action}`)).toEqual(['household:create', 'resident:create']);
  expect(pushes[0].ops[1].payload.household_uuid).toBe(pushes[0].ops[0].uuid);

  const after = await page.evaluate(async () => (await window.__bhc.store.listHouseholds()).map((h) => [h.household_no, h.sync_state]));
  expect(after).toEqual([['202611-BHCT-00042', 'synced']]);
  expect(await page.evaluate(() => window.__bhc.store.getMeta('last_pull_cursor'))).toBe(7);
  await expect(page.locator('[data-sync-status]')).toContainText('Nothing waiting');

  // Syncing again sends nothing
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.locator('[data-sync-status]')).toContainText('Nothing waiting');
  expect(pushes).toHaveLength(1);
});

test('the local data is encrypted at rest in the browser database', async ({ page }) => {
  await setup(page);
  await page.goto('/me');
  await passGate(page);
  await page.evaluate(() => window.__bhc.setup('123456'));
  await page.evaluate(() => window.__bhc.encode({ zone_id: 1, date_of_visit: '2026-11-30', address_line: 'Secret Lane 99' },
    [{ last_name: 'Zzyzx', first_name: 'Quill', relation_to_head: 'HEAD', birth_date: '1990-01-01', sex: 'F', civil_status_code: 'M', education_code: 'HG', medical_conditions: [] }]));
  const dump = await page.evaluate(async () => {
    const db = window.__bhc.store.db;
    const rows = { households: await db.households.toArray(), residents: await db.residents.toArray(), outbox: await db.outbox.toArray() };
    return JSON.stringify(rows, (k, v) => (v instanceof Uint8Array ? Array.from(v) : v));
  });
  for (const secret of ['Zzyzx', 'Quill', 'Secret Lane']) expect(dump).not.toContain(secret);
});

test('wrong PIN is refused and the right one unlocks the same data', async ({ page }) => {
  await setup(page);
  await page.goto('/me');
  await passGate(page);
  await page.evaluate(() => window.__bhc.setup('123456'));
  await page.evaluate(() => window.__bhc.encode({ zone_id: 1, date_of_visit: '2026-11-30' }, []));
  await page.evaluate(() => window.__bhc.store.lock());
  const wrong = await page.evaluate(async () => { try { await window.__bhc.store.unlock('000000'); return 'opened'; } catch (e) { return e.name; } });
  expect(wrong).toBe('WrongPinError');
  const count = await page.evaluate(async () => { await window.__bhc.store.unlock('123456'); return (await window.__bhc.store.listHouseholds()).length; });
  expect(count).toBe(1);
});
