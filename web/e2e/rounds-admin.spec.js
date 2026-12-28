import { test, expect } from '@playwright/test';
import { session, mockApi, ADMIN } from './helpers.js';

// Admin rounds: progress, changes summary, compare (BUILD_PLAN.md 8.7, 8.8). The API is mocked.
const R1 = { id: 2, uuid: 'u2', name: '2027 Q1', round_type: 'QUARTERLY', starts_on: '2027-01-01', ends_on: '2027-03-31', status: 'OPEN', zone_ids: [1, 2] };
const R0 = { id: 1, uuid: 'u1', name: 'Initial profiling', round_type: 'ANNUAL', starts_on: '2026-10-01', ends_on: '2026-11-30', status: 'CLOSED', zone_ids: [1, 2, 3] };
const p = (zone_id, zone_name, over) => ({ zone_id, zone_name, ...over });
const GROUPS = ['N', 'I', 'PSAC', 'SAC', 'AD', 'A', 'SC'];

test('Admin sees progress and changes per zone and compares two rounds', async ({ page, viewport }) => {
  await session(page, ADMIN);
  let created;
  await mockApi(page, (url, req) => {
    if (url.pathname === '/api/rounds' && req.method() === 'POST') { created = req.postDataJSON(); return { ...R1, id: 3, name: created.name }; }
    if (url.pathname === '/api/rounds') return { items: [R1, R0] };
    if (url.pathname === '/api/rounds/compare') return { a: R1, b: R0, groups: GROUPS, items: GROUPS.map((g, i) => ({ zone_id: 1, zone_name: 'Zone 1', age_risk_group: g, a: i, b: i + 2, change: 2 })) };
    if (url.pathname === '/api/rounds/2/progress') return { round: R1, puroks: [p(1, 'Zone 1', { households: 10, to_visit: 4, visited: 5, not_home: 1, refused: 0, moved_away: 0, house_vacant: 0, percent_done: 50 })], total: { households: 10, to_visit: 4, visited: 5, not_home: 1, refused: 0, moved_away: 0, house_vacant: 0, percent_done: 50 } };
    if (url.pathname === '/api/rounds/2/changes') return { round: R1, puroks: [p(1, 'Zone 1', { new_members: 3, deaths: 1, moved_out: 2, new_pregnancies: 1, new_pwd: 0, new_seniors: 2 })], total: { new_members: 3, deaths: 1, moved_out: 2, new_pregnancies: 1, new_pwd: 0, new_seniors: 2 } };
    return undefined;
  });
  await page.goto('/rounds');
  await expect(page.locator('[data-round]')).toHaveCount(2);
  await page.locator('[data-round="2"] button').click();
  const progress = page.locator('[data-table="progress"]');
  await expect(progress.locator('[data-purok="1"] [data-col="visited"]')).toHaveText('5');
  await expect(progress.locator('[data-total] [data-col="percent_done"]')).toHaveText('50');
  const changes = page.locator('[data-table="changes"]');
  await expect(changes.locator('[data-total] [data-col="deaths"]')).toHaveText('1');
  await expect(changes.locator('[data-total] [data-col="new_seniors"]')).toHaveText('2');

  await page.getByRole('radio', { name: 'Initial profiling' }).click();
  await expect(page.locator('[data-table="compare"] [data-group="PSAC"]')).toHaveText('2 to 4 (+2)');

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);

  // Opening a round sends the form
  await page.getByLabel('Name').fill('2027 Q2');
  await page.getByLabel('Start date').fill('2027-04-01');
  await page.getByLabel('End date').fill('2027-06-30');
  await page.getByLabel(/Zone 1/).check();
  await page.getByRole('button', { name: 'Open round' }).click();
  await expect.poll(() => created?.name).toBe('2027 Q2');
  expect(created).toMatchObject({ round_type: 'QUARTERLY', starts_on: '2027-04-01', ends_on: '2027-06-30', zone_ids: [1] });
});

test('the masterlist takes a round filter and sends the round with the request', async ({ page }) => {
  await session(page, ADMIN);
  const asked = [];
  await mockApi(page, (url) => {
    if (url.pathname === '/api/rounds') return { items: [R1, R0] };
    if (url.pathname === '/api/masterlists') { asked.push(url.searchParams.get('round_id')); return { category: url.searchParams.get('category'), total: 0, items: [], generated_at: new Date().toISOString() }; }
    return undefined;
  });
  await page.goto('/masterlists');
  await page.getByRole('radio', { name: '2027 Q1' }).click();
  await expect.poll(() => asked.includes('2')).toBe(true);
  await expect(page.getByText(/Ages as of/)).toBeVisible();
});
