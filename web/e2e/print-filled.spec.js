import { test, expect } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { session, mockApi, openBhw, passGate, seedLocal } from './helpers.js';

// Filled forms (BUILD_PLAN.md 9, 8.9): household now, visit snapshot, batch per purok, and the second page for 15 members.
const ROUND = { uuid: '33333333-3333-4333-8333-333333333333', name: '2027 Q1', round_type: 'QUARTERLY', starts_on: '2027-01-01', ends_on: '2027-03-31', status: 'OPEN', zone_ids: [1] };
const H = { uuid: '11111111-1111-4111-8111-111111111111', zone_id: 1, household_no: '202611-BHCT-00012', date_of_visit: '2026-11-03', address_line: 'Riverside St.', water_source_code: 'LV3', toilet_facility_code: 'P', is_4ps_household: true, fourps_household_id: '4PS-77', reviewed_by_name: 'Maria Santos, RM', row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced' };
const H2 = { uuid: '22222222-2222-4222-8222-222222222222', zone_id: 1, household_no: 'PENDING-22222222', date_of_visit: '2026-11-04', row_version: 1, is_active: true, updated_at: 'x', sync_state: 'saved' };
const mem = (n, over = {}) => ({ uuid: `a${String(n).padStart(7, '0')}-1111-4111-8111-111111111111`, household_uuid: H.uuid, last_name: 'Reyes', first_name: `Member${n}`, middle_name: null, relation_to_head: 'OTHER', relation_other: 'Relative', birth_date: '1995-01-01', sex: 'M', civil_status_code: 'S', education_code: 'HG', is_pregnant: false, is_pwd: false, row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced', medical_conditions: [], ...over });
const MEMBERS = [
  mem(1, { first_name: 'Head', relation_to_head: 'HEAD', relation_other: undefined, birth_date: '1980-06-06', sex: 'M' }),
  mem(2, { first_name: 'Lina', relation_to_head: 'SPOUSE', relation_other: undefined, sex: 'F', birth_date: '1996-02-02', civil_status_code: 'M', is_pregnant: true, lmp_date: '2026-09-02', uses_fp: true, fp_method_code: 'IMP', fp_status_code: 'CU', philhealth_id: '012345678901', medical_conditions: [{ condition_code: 'HPN', other_specify: null }] }),
  ...Array.from({ length: 13 }, (_, i) => mem(i + 3)),
];
const SOLO = { ...mem(99), uuid: 'b0000099-1111-4111-8111-111111111111', household_uuid: H2.uuid, first_name: 'Solo', relation_to_head: 'HEAD', relation_other: undefined };
const outDir = path.resolve(process.cwd(), '../docs/forms');

async function setup(page) {
  await session(page);
  await mockApi(page);
  await openBhw(page, '/me');
  await page.evaluate(async (round) => { await window.__bhc.store.putRounds([round]); }, ROUND);
  await seedLocal(page, { households: [H, H2], residents: [...MEMBERS, SOLO] });
  await page.reload();
  await passGate(page);
}
const open = async (page, url) => { await page.goto(url); await passGate(page); };

test('15 members print on two pages: header and meta repeat, legends once, members in paper order', async ({ page }, info) => {
  await setup(page);
  await open(page, `/print/household/${H.uuid}`);
  await expect(page.locator('[data-print-page]')).toHaveCount(2);
  await expect(page.locator('[data-form-table] thead')).toHaveCount(2);
  await expect(page.locator('.pf-meta')).toHaveCount(2);
  await expect(page.locator('[data-legends]')).toHaveCount(1);
  await expect(page.locator('[data-print-page]').nth(1).locator('[data-legends]')).toHaveCount(1); // legends on the last page only
  const rows = page.locator('[data-form-row]');
  await expect(rows).toHaveCount(26);
  const cell = (r, c) => rows.nth(r).locator('td').nth(c - 1);
  // Head first, spouse second
  await expect(cell(0, 4)).toHaveText('Reyes');
  await expect(cell(0, 5)).toHaveText('Head');
  await expect(cell(0, 7)).toHaveText('1');
  await expect(cell(1, 7)).toHaveText('2');
  await expect(cell(2, 7)).toHaveText('5 - Relative');
  // Household values repeat on each row
  await expect(cell(0, 1)).toHaveText('2026-11-03');
  await expect(cell(14, 2)).toHaveText('202611-BHCT-00012');
  await expect(cell(14, 15)).toHaveText('Yes - 4PS-77');
  await expect(cell(0, 25)).toHaveText('Lv III');
  // Page 2 has rows 14 and 15, and the rest of the table is blank
  await expect(page.locator('[data-print-page]').nth(1).locator('[data-form-row]').first().locator('td').nth(4)).toHaveText('Member14');
  // A pregnant woman of 30 on an implant with HPN
  await expect(cell(1, 5)).toHaveText('Lina');
  await expect(cell(1, 19)).toHaveText('HPN');
  await expect(cell(1, 21)).toHaveText('2026-09-02');
  await expect(cell(1, 22)).toHaveText('Y');
  await expect(cell(1, 23)).toHaveText('IMP');
  await expect(cell(1, 24)).toHaveText('CU');
  await expect(cell(1, 16)).toHaveText('012345678901');
  // A man: LMP and family planning columns stay blank
  for (const c of [21, 22, 23, 24]) await expect(cell(0, c)).toHaveText('');
  await expect(page.locator('[data-quarter="4"]').first()).toHaveClass(/pf-box-on/);
  await expect(page.locator('.pf-meta').first()).toContainText('Maria Santos, RM');

  if (info.project.name === 'desktop') {
    await page.emulateMedia({ media: 'print' });
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, 'household-15-members.pdf'), pdf);
    expect((readFileSync(path.join(outDir, 'household-15-members.pdf'), 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length).toBe(2);
  }
});

test('a visit prints from its snapshot, even after the household changed', async ({ page }) => {
  await setup(page);
  const snapMembers = [MEMBERS[0], { ...MEMBERS[1], first_name: 'Lina', occupation: 'Seamstress' }];
  await page.evaluate(async ([round, h, members]) => {
    await window.__bhc.store.putVisit({ uuid: 'c1111111-1111-4111-8111-111111111111', round_uuid: round, household_uuid: h.uuid, date_of_visit: '2027-02-10', outcome: 'VISITED', attempts: 1, notice_given: true, notes: null, snapshot: { household: { ...h, address_line: 'Old address' }, members }, visited_by: 2, sync_state: 'synced' });
  }, [ROUND.uuid, H, snapMembers]);
  await open(page, '/print/visit/c1111111-1111-4111-8111-111111111111');
  await expect(page.locator('[data-form-row]').first().locator('td').nth(0)).toHaveText('2027-02-10');
  await expect(page.locator('[data-print-page]')).toHaveCount(1);
  const filled = page.locator('[data-form-row]').filter({ hasText: 'Lina' });
  await expect(filled.locator('td').nth(26)).toHaveText('Seamstress'); // the snapshot, not today's data
  await expect(page.locator('[data-form-row]').filter({ hasText: 'Member3' })).toHaveCount(0); // members added later are not on it
  await expect(page.locator('[data-quarter="1"]')).toHaveClass(/pf-box-on/);
  await expect(page.getByText('Demo BHW One')).toBeVisible();
});

test('the purok batch gives one pre-filled form per household with the date of visit blank', async ({ page }) => {
  await setup(page);
  await open(page, `/print/round/${ROUND.uuid}/zone/1`);
  await expect(page.locator('[data-print-form]')).toHaveCount(2);
  await expect(page.locator('[data-print-page]')).toHaveCount(3); // 15 members take two pages, the other household one
  const first = page.locator('[data-form-row]').first();
  await expect(first.locator('td').nth(0)).toHaveText('');
  await expect(first.locator('td').nth(4)).toHaveText('Head');
  for (const q of [1, 2, 3, 4]) await expect(page.locator(`[data-quarter="${q}"]`).first()).not.toHaveClass(/pf-box-on/);
  // The second form is the household that has not synced: its label and the mark show
  await expect(page.locator('[data-print-form]').nth(1)).toContainText('PENDING-22222222');
  await expect(page.locator('[data-unsynced]')).toHaveCount(1);
});

test('a purok that is not yours cannot be printed', async ({ page }) => {
  await setup(page);
  await open(page, `/print/round/${ROUND.uuid}/zone/2`);
  await expect(page.getByRole('alert')).toContainText('not part of the round, or not yours');
});
