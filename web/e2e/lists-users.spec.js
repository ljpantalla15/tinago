import { test, expect } from '@playwright/test';
import { passGate, seedLocal } from './helpers.js';

// Lists (masterlists) and Users screens (BUILD_PLAN.md 5.3, 5.9). The API is mocked.
const USERS = {
  BHW: { id: 2, username: 'bhw1', full_name: 'Demo BHW One', role: 'BHW', zone_ids: [1] },
  ADMIN: { id: 1, username: 'admin1', full_name: 'Demo Administrator', role: 'ADMIN', zone_ids: [] },
};
const ROWS = [
  { id: 1, household_id: 1, household_no: '202611-BHCT-00012', zone_id: 1, zone_name: 'Purok 1', last_name: 'Reyes', first_name: 'Antonio', middle_name: 'Santos', relation_to_head: 'HEAD', birth_date: '1958-08-30', age_years: 68, age_months: 3, age_risk_group: 'SC', sex: 'M', is_pregnant: false, is_pwd: false, medical_conditions: [] },
  { id: 2, household_id: 1, household_no: '202611-BHCT-00012', zone_id: 1, zone_name: 'Purok 1', last_name: 'Reyes', first_name: 'Luisa', middle_name: null, relation_to_head: 'SPOUSE', birth_date: '1961-10-30', age_years: 65, age_months: 1, age_risk_group: 'SC', sex: 'F', is_pregnant: false, is_pwd: false, medical_conditions: [] },
];

async function open(page, role) {
  await page.addInitScript((u) => {
    sessionStorage.setItem('bhc_token', 't');
    sessionStorage.setItem('bhc_user', JSON.stringify(u));
    localStorage.setItem(`bhc.privacy.ack.${u.id}`, '1');
    localStorage.setItem(`bhc.tour.seen.${u.id}`, '1');
    localStorage.setItem('bhc.e2e', '1');
  }, USERS[role]);
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    let body = { items: [], total: 0 };
    if (url.pathname === '/api/masterlists') body = { category: url.searchParams.get('category'), items: ROWS, total: ROWS.length, page: 1, page_size: 100 };
    else if (url.pathname === '/api/residents') body = { items: ROWS, total: ROWS.length, total_households: 1, page: 1, page_size: 100 };
    else if (url.pathname === '/api/users') body = { items: [{ ...USERS.BHW, is_active: true, last_login_at: null }, { ...USERS.ADMIN, is_active: true, last_login_at: null }], total: 2, page: 1, page_size: 100 };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

const yearsAgo = (y) => new Date(Date.UTC(new Date().getUTCFullYear() - y, new Date().getUTCMonth(), new Date().getUTCDate() - 3)).toISOString().slice(0, 10);
const HH = { uuid: 'h1', zone_id: 1, household_no: '202611-BHCT-00012', date_of_visit: '2026-11-03', is_active: true, row_version: 1, updated_at: 'x', sync_state: 'synced' };
const person = (uuid, first, birth, extra = {}) => ({ uuid, household_uuid: 'h1', last_name: 'Reyes', first_name: first, middle_name: null, relation_to_head: 'OTHER', birth_date: birth, sex: 'F', is_pregnant: false, is_pwd: false, row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced', medical_conditions: [], ...extra });
const PEOPLE = [
  person('p1', 'Antonio', yearsAgo(68), { sex: 'M', relation_to_head: 'HEAD' }),
  person('p2', 'Luisa', yearsAgo(65)),
  person('p3', 'Jose', yearsAgo(3), { sex: 'M' }),
  person('p4', 'Ana', yearsAgo(24), { is_pregnant: true }),
  person('p5', 'Pia', yearsAgo(30), { is_pwd: true, disability_type_code: 'VISUAL' }),
];

/** A BHW opens Lists with households on the phone. Lists build from the local copy, no server call. */
async function openLists(page) {
  await open(page, 'BHW');
  await page.goto('/masterlists');
  await passGate(page);
  await seedLocal(page, { households: [HH], residents: PEOPLE });
  await page.reload();
  await passGate(page);
}

test('Lists: program cards with counts from the phone, chips, and the right view per screen size', async ({ page, viewport }) => {
  await openLists(page);
  const cards = page.locator('[data-list-cards]').getByRole('button');
  await expect(cards).toHaveCount(5);
  await expect(cards.nth(0)).toContainText('Senior citizens');
  await expect(cards.nth(0)).toContainText('2');
  await expect(cards.nth(1)).toContainText('1'); // under five
  await expect(cards.nth(4)).toContainText('5'); // all residents
  await expect(page.getByRole('radiogroup', { name: /Purok/ })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: /Order by/ })).toBeVisible();

  await cards.nth(0).click();
  await expect(cards.nth(0)).toHaveAttribute('aria-pressed', 'true');
  if (viewport.width < 768) {
    await expect(page.locator('[data-list-resident]')).toHaveCount(2);
    await expect(page.locator('.sheet-desk')).toBeHidden();
  } else {
    await expect(page.locator('.sheet-desk')).toBeVisible();
    await expect(page.locator('[data-list-cards-phone]')).toBeHidden();
  }
  await expect(page.getByRole('button', { name: 'Print masterlist' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('Lists work with no connection', async ({ page, context }) => {
  await openLists(page);
  await context.setOffline(true);
  await page.locator('[data-list-cards]').getByRole('button').nth(2).click(); // Pregnant
  await expect(page.locator('[data-list-meta]')).toContainText('1');
  await page.locator('[data-list-cards]').getByRole('button').nth(3).click(); // PWD
  await expect(page.locator('[data-list-meta]')).toContainText('1');
  await context.setOffline(false);
});

test('Lists: Admin purok chip sends the purok to the server', async ({ page }) => {
  await open(page, 'ADMIN');
  const urls = [];
  page.on('request', (r) => { if (r.url().includes('/api/masterlists')) urls.push(new URL(r.url())); });
  await page.goto('/masterlists');
  await page.getByRole('radiogroup', { name: /Purok/ }).getByRole('radio', { name: /Purok 1/ }).click();
  await expect.poll(() => urls.some((u) => u.searchParams.get('zone_id') === '1')).toBe(true);
});

test('Users: Admin sees accounts, and the role is a chip choice', async ({ page }) => {
  await open(page, 'ADMIN');
  await page.goto('/users');
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
  await expect(page.getByText('Demo BHW One').first()).toBeVisible();
  await page.getByRole('button', { name: 'Create account' }).click();
  const role = page.getByRole('radiogroup', { name: /Role/ });
  await expect(role).toBeVisible();
  await expect(role.getByRole('radio')).toHaveCount(2);
  await role.getByRole('radio', { name: /ADMIN/ }).click();
  await expect(role.getByRole('radio', { checked: true })).toHaveAttribute('aria-label', /ADMIN/);
  for (const chip of await role.getByRole('radio').all()) expect((await chip.boundingBox()).height).toBeGreaterThanOrEqual(48);
});
