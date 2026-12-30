import { test, expect } from '@playwright/test';
import { residentUpdateSchema } from '@bhc/shared';
import { session, mockApi, openBhw, passGate, seedLocal } from './helpers.js';

const RESIDENT = {
  id: 7, household_id: 3, household_no: '202611-BHCT-00007', zone_id: 1, zone_name: 'Zone 1',
  last_name: 'Reyes', first_name: 'Bea', middle_name: null, relation_to_head: 'HEAD', relation_other: null,
  birth_date: '1990-04-02', age_years: 36, age_months: 8, age_risk_group: 'A', sex: 'F', civil_status_code: 'S',
  education_code: 'HG', religion_code: 'RC', religion_other: null, ethnic_group: 'NON_IP', occupation: null,
  philhealth_id: null, philhealth_membership: null, philhealth_category: null, is_pregnant: false, lmp_date: null,
  uses_fp: false, fp_method_code: null, fp_method_other: null, fp_status_code: null, is_pwd: false,
  disability_type_code: null, medical_conditions: [], is_active: true, updated_at: '2026-12-01T00:00:00Z',
};

test('a BHW changes birth date, sex, and religion from the Residents screen', async ({ page }) => {
  let sent;
  await session(page);
  await mockApi(page, (url, req) => {
    if (req.method() === 'PATCH' && url.pathname === '/api/residents/7') { sent = req.postDataJSON(); return RESIDENT; }
    if (url.pathname === '/api/residents') return { items: [RESIDENT], total: 1, total_residents: 1, total_households: 1 };
    return undefined;
  });
  await openBhw(page, '/residents');
  await page.getByRole('button', { name: 'Edit record' }).click();
  const form = page.locator('#resident-edit-form');
  await form.locator('input[type="date"]').fill('1989-05-03');
  await form.getByRole('radiogroup', { name: 'Sex' }).getByRole('radio', { name: /Male/ }).first().click();
  await form.getByRole('radiogroup', { name: 'Religion' }).getByRole('radio', { name: /Islam/ }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(() => sent).toBeTruthy();
  expect(sent).toMatchObject({ birth_date: '1989-05-03', sex: 'M', religion_code: 'ISL', uses_fp: null, is_pregnant: false });
  expect(residentUpdateSchema.safeParse(sent).success).toBe(true);
});

const HH_ID = '44444444-4444-4444-8444-444444444444';
const HH = { uuid: HH_ID, zone_id: 1, household_no: '202611-BHCT-00012', date_of_visit: '2026-11-03', is_active: true, row_version: 1, updated_at: 'x', sync_state: 'synced' };
const person = (uuid, first, extra = {}) => ({ uuid, household_uuid: HH_ID, last_name: 'Santos', first_name: first, middle_name: null, relation_to_head: 'OTHER', birth_date: '1980-01-01', sex: 'F', is_pregnant: false, is_pwd: false, row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced', medical_conditions: [], ...extra });

for (const [how, cut] of [
  ['the phone is offline', (page, context) => context.setOffline(true)],
  ['the server cannot be reached', (page) => page.route('**/api/residents?**', (route) => route.abort())],
]) {
  test(`search on Home finds residents on the phone when ${how}`, async ({ page, context }) => {
    await session(page);
    await mockApi(page);
    await openBhw(page, '/');
    await seedLocal(page, { households: [HH], residents: [person('p1', 'Carlo', { relation_to_head: 'HEAD', sex: 'M' }), person('p2', 'Dina')] });
    await page.reload();
    await passGate(page);
    await cut(page, context);
    await page.getByLabel('Find a resident by name').fill('dina santos');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    const row = page.locator('tr.row-click');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Santos, Dina');
    await expect(page.getByText('You are seeing the copy on this device')).toBeVisible();
    await expect(page.getByRole('button', { name: /^(Edit|Deactivate)/ })).toHaveCount(0); // these need the server
    await row.getByRole('button', { name: /View profile/ }).click();
    await expect(page.getByRole('button', { name: 'Edit profile' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Close', exact: true }).last().click();
    await page.getByRole('button', { name: 'Open household' }).click();
    await expect(page).toHaveURL(new RegExp(`/households/${HH_ID}$`));
    await expect(page.getByText('Santos, Carlo').first()).toBeVisible();
  });
}

test('Edit and Deactivate show their names, not only icons', async ({ page }) => {
  await session(page);
  await mockApi(page, (url) => (url.pathname === '/api/residents' ? { items: [RESIDENT], total: 1, total_residents: 1, total_households: 1 } : undefined));
  await openBhw(page, '/residents');
  await expect(page.getByRole('button', { name: 'Edit record of Bea Reyes' })).toHaveText('Edit');
  await expect(page.getByRole('button', { name: 'Deactivate Bea Reyes' })).toHaveText('Deactivate');
  for (const mode of ['By household', 'By name']) { // the last button must not be cut off at the table edge
    await page.getByRole('button', { name: mode }).click();
    await expect(page.locator('tr.row-click')).toHaveCount(1);
    expect(await page.locator('.table-wrap').first().evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});
