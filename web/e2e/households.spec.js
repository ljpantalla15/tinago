import { test, expect } from '@playwright/test';
import { session, mockApi, openBhw, passGate, seedLocal, ADMIN } from './helpers.js';

// Households and member cards (BUILD_PLAN.md 5.5). A BHW reads the phone's own copy, an Admin reads the API.
const today = new Date();
const iso = (d) => d.toISOString().slice(0, 10);
const yearsAgo = (y) => iso(new Date(Date.UTC(today.getUTCFullYear() - y, today.getUTCMonth(), today.getUTCDate() - 3)));

const H1 = { uuid: '11111111-1111-4111-8111-111111111111', zone_id: 1, household_no: '202611-BHCT-00012', date_of_visit: '2026-11-03', address_line: 'Riverside St.', water_source_code: 'LV3', toilet_facility_code: 'P', is_4ps_household: true, row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced' };
const H2 = { uuid: '22222222-2222-4222-8222-222222222222', zone_id: 1, household_no: 'PENDING-22222222', date_of_visit: '2026-11-04', row_version: 1, is_active: true, updated_at: 'x', sync_state: 'saved' };
const r = (uuid, h, first, rel, birth, extra = {}) => ({ uuid, household_uuid: h, last_name: 'Dela Cruz', first_name: first, middle_name: null, relation_to_head: rel, birth_date: birth, sex: 'F', is_pregnant: false, is_pwd: false, row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced', medical_conditions: [], ...extra });
const MEMBERS = [
  r('a1111111-1111-4111-8111-111111111111', H1.uuid, 'Maria', 'HEAD', yearsAgo(41), { middle_name: 'Santos' }),
  r('a2222222-2222-4222-8222-222222222222', H1.uuid, 'Jose', 'SON', yearsAgo(3), { sex: 'M' }),
  r('a3333333-3333-4333-8333-333333333333', H1.uuid, 'Lourdes', 'OTHER', yearsAgo(67), { relation_other: 'Mother', is_pwd: true }),
  r('a4444444-4444-4444-8444-444444444444', H1.uuid, 'Ana', 'DAUGHTER', yearsAgo(24), { is_pregnant: true }),
  { ...r('b1111111-1111-4111-8111-111111111111', H2.uuid, 'Ramon', 'HEAD', yearsAgo(40), { sex: 'M' }), last_name: 'Santos', sync_state: 'saved' },
];

async function openSeeded(page, url = '/households') {
  await session(page);
  await mockApi(page);
  await openBhw(page, '/me');
  await seedLocal(page, { households: [H1, H2], residents: MEMBERS });
  await page.reload();
  await passGate(page);
  await page.goto(url);
  await passGate(page);
}

test('a BHW sees households from the phone: number or PENDING label, head, zone, members, visit, sync state', async ({ page }) => {
  await openSeeded(page);
  const cards = page.locator('[data-household-card]');
  await expect(cards).toHaveCount(2);
  const pending = cards.first(); // newest visit first
  await expect(pending).toContainText('PENDING-22222222');
  await expect(pending).toContainText('Santos, Ramon');
  await expect(pending).toContainText('1 member');
  await expect(pending.locator('[data-sync-state="saved"]')).toBeVisible();
  const synced = cards.nth(1);
  await expect(synced).toContainText('202611-BHCT-00012');
  await expect(synced).toContainText('Dela Cruz, Maria');
  await expect(synced).toContainText('Zone 1');
  await expect(synced).toContainText('4 members');
  await expect(synced).toContainText('2026-11-03');
  await expect(synced.locator('[data-sync-state="synced"]')).toBeVisible();
  await expect(page.locator('[data-household-count]')).toHaveText('2 households');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('the household list works with no connection', async ({ page, context }) => {
  await openSeeded(page);
  await context.setOffline(true);
  await page.getByRole('searchbox', { name: 'Search households' }).fill('lourdes');
  await expect(page.locator('[data-household-card]')).toHaveCount(1);
  await expect(page.locator('[data-household-card]')).toContainText('202611-BHCT-00012');
  await context.setOffline(false);
});

test('search narrows on a member name or a household number, and Add household opens the wizard', async ({ page }) => {
  await openSeeded(page);
  const search = page.getByRole('searchbox', { name: 'Search households' });
  await search.fill('ramon');
  await expect(page.locator('[data-household-card]')).toHaveCount(1);
  await search.fill('00012');
  await expect(page.locator('[data-household-card]')).toHaveCount(1);
  await search.fill('zzz');
  await expect(page.locator('[data-empty]')).toContainText('No households match');
  await search.fill('');
  await page.getByRole('button', { name: 'Add household' }).click();
  await expect(page).toHaveURL(/\/households\/new$/);
});

test('a household opens to member cards with age, age group, and programme badges', async ({ page }) => {
  await openSeeded(page);
  await page.locator('[data-household-card]').filter({ hasText: '202611-BHCT-00012' }).click();
  await expect(page).toHaveURL(new RegExp(`/households/${H1.uuid}$`));
  await expect(page.locator('[data-household-header]')).toContainText('202611-BHCT-00012');
  const cards = page.locator('[data-member-card]');
  await expect(cards).toHaveCount(4);
  const maria = cards.nth(0);
  await expect(maria).toContainText('Dela Cruz, Maria S.');
  await expect(maria).toContainText('Relation 1, Head');
  await expect(maria.locator('[data-age]')).toHaveText(/^41y \d+m$/);
  const jose = cards.nth(1);
  await expect(jose).toContainText('Relation 3, Son');
  await expect(jose).toContainText('PSAC');
  await expect(jose).toContainText('Under five');
  await expect(cards.nth(2)).toContainText('Pregnant'); // Ana, the daughter
  const lourdes = cards.nth(3); // others come last
  await expect(lourdes).toContainText('Relation 5, Mother');
  await expect(lourdes).toContainText('SC');
  await expect(lourdes).toContainText('Senior');
  await expect(lourdes).toContainText('PWD');
});

test('a pending household shows its label and Saved on phone', async ({ page }) => {
  await openSeeded(page, `/households/${H2.uuid}`);
  await expect(page.locator('[data-household-header]')).toContainText('PENDING-22222222');
  await expect(page.locator('[data-household-header] [data-sync-state="saved"]')).toBeVisible();
});

test('Admin reads households from the server and has no Add button', async ({ page }) => {
  await session(page, ADMIN);
  await mockApi(page, (url) => (url.pathname === '/api/households'
    ? { items: [{ id: 1, household_no: '202611-BHCT-00012', zone_id: 1, zone_name: 'Zone 1', date_of_visit: '2026-11-03', address_line: null, member_count: 4, head_name: 'Dela Cruz, Maria' }], page: 1, page_size: 20, total: 1 }
    : undefined));
  await page.goto('/households');
  await expect(page.locator('[data-household-card]')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Add household' })).toHaveCount(0);
});

test('the Households tab opens this screen', async ({ page, viewport }) => {
  await session(page);
  await mockApi(page);
  await openBhw(page, '/');
  if (viewport.width < 768) await page.locator('[data-bottom-nav]').getByRole('link', { name: 'Households' }).click();
  else await page.locator('[data-side-nav]').getByRole('link', { name: 'Households' }).click();
  await expect(page).toHaveURL(/\/households$/);
  await expect(page.locator('[data-screen-title]')).toHaveText('Households');
});

// Regression: a household with no recorded head has a null head name. It must not blank the app.
test('a BHW opens Households when one household has no head', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await session(page);
  await mockApi(page);
  await openBhw(page, '/me');
  await seedLocal(page, { households: [H1, H2], residents: MEMBERS.filter((m) => m.household_uuid === H1.uuid) });
  await page.goto('/households');
  await passGate(page);
  await expect(page.locator('[data-household-card]')).toHaveCount(2);
  await expect(page.getByText('No head recorded')).toBeVisible();
  expect(errors).toEqual([]);
});

test('an Admin opens Households when one household has no head', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await session(page, ADMIN);
  await mockApi(page, (url) => (url.pathname === '/api/households'
    ? { items: [{ id: 9, household_no: '202611-BHCT-00009', zone_id: 1, zone_name: 'Zone 1', address_line: null, member_count: 0, head_name: null, date_of_visit: '2026-11-03' }], total: 1 }
    : undefined));
  await page.goto('/households');
  await expect(page.locator('[data-household-card]')).toContainText('No head recorded');
  expect(errors).toEqual([]);
});
