import { test, expect } from '@playwright/test';
import { residentUpdateSchema } from '@bhc/shared';
import { session, mockApi, openBhw } from './helpers.js';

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
