import { test, expect } from '@playwright/test';
import { session, mockApi, openBhw, passGate, seedLocal } from './helpers.js';

// Revisit flow (BUILD_PLAN.md 8.4, 5.5): round list, outcome, member cards, one saved group.
const ROUND = { uuid: '33333333-3333-4333-8333-333333333333', name: '2027 Q1', round_type: 'QUARTERLY', starts_on: '2027-01-01', ends_on: '2027-03-31', status: 'OPEN', zone_ids: [1] };
const H1 = { uuid: '11111111-1111-4111-8111-111111111111', zone_id: 1, household_no: '202611-BHCT-00012', date_of_visit: '2026-11-03', address_line: 'Riverside St.', water_source_code: 'LV3', toilet_facility_code: 'P', is_4ps_household: false, row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced' };
const H2 = { uuid: '22222222-2222-4222-8222-222222222222', zone_id: 1, household_no: '202611-BHCT-00013', date_of_visit: '2026-11-04', address_line: 'Alley 2', row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced' };
const r = (uuid, h, first, rel, birth, extra = {}) => ({ uuid, household_uuid: h, last_name: 'Reyes', first_name: first, middle_name: null, relation_to_head: rel, birth_date: birth, sex: 'F', civil_status_code: 'M', education_code: 'HG', is_pregnant: false, is_pwd: false, row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced', medical_conditions: [], ...extra });
const ANA = 'a1111111-1111-4111-8111-111111111111';
const BEN = 'a2222222-2222-4222-8222-222222222222';
const MEMBERS = [
  r(ANA, H1.uuid, 'Ana', 'HEAD', '1985-05-05', { occupation: 'Vendor' }),
  r(BEN, H1.uuid, 'Ben', 'SPOUSE', '1983-03-03', { sex: 'M' }),
  r('b1111111-1111-4111-8111-111111111111', H2.uuid, 'Cora', 'HEAD', '1970-01-01'),
];

async function setup(page) {
  await session(page);
  await mockApi(page, (url, req) => {
    if (url.pathname === '/api/sync/pull') return { cursor: 1, has_more: false, households: [], residents: [], rounds: [], visits: [] };
    return undefined;
  });
  await openBhw(page, '/me');
  await page.evaluate(async (round) => { await window.__bhc.store.putRounds([round]); }, ROUND);
  await seedLocal(page, { households: [H1, H2], residents: MEMBERS });
  await page.reload();
  await passGate(page);
  await page.goto('/round');
  await passGate(page);
}
const count = (page, key) => page.locator(`[data-round-group="${key}"] [data-count]`);

test('the round lists households as To visit, Not home, and Done, and search narrows them', async ({ page }) => {
  await setup(page);
  await expect(page.getByRole('heading', { name: '2027 Q1' })).toBeVisible();
  await expect(count(page, 'todo')).toHaveText('2');
  await expect(count(page, 'nothome')).toHaveText('0');
  await expect(count(page, 'done')).toHaveText('0');
  await page.getByLabel('Search households').fill('cora');
  await expect(count(page, 'todo')).toHaveText('1');
  await page.getByLabel('Search households').fill('00012');
  await expect(page.locator('[data-round-household]')).toHaveCount(1);
});

test('the visit screen names the family, the number, and the address', async ({ page }) => {
  await setup(page);
  await page.locator(`[data-round-household="${H1.uuid}"] a`).click();
  await expect(page.locator('[data-visit-head]')).toHaveText('Reyes, Ana');
  await expect(page.getByText(H1.household_no)).toBeVisible();
  await expect(page.getByText('Zone 1, Riverside St.')).toBeVisible();
});

test('Not home saves in one tap and moves the household to the Not home list', async ({ page, context }) => {
  await setup(page);
  await context.setOffline(true); // keep the changes in the outbox so the spec can read them
  await page.locator(`[data-round-household="${H2.uuid}"] a`).click();
  await page.getByRole('radio', { name: /Not home/ }).click();
  await page.locator('[data-save-visit]').click();
  await expect(page).toHaveURL(/\/round$/);
  await expect(count(page, 'nothome')).toHaveText('1');
  await expect(count(page, 'todo')).toHaveText('1');
  const v = await page.evaluate(async (id) => (await window.__bhc.store.listOutbox()).map((o) => [o.entity, o.action, o.payload.outcome ?? null]), H2.uuid);
  expect(v).toContainEqual(['visit', 'create', 'NOT_HOME']);
});

test('Visited: No change, Update, Left household, and a new member save as one group', async ({ page, context }) => {
  await setup(page);
  await context.setOffline(true);
  await page.locator(`[data-round-household="${H1.uuid}"] a`).click();
  await page.getByRole('radio', { name: /Visited/ }).click();

  const cards = page.locator('[data-member-card]');
  await expect(cards).toHaveCount(2);
  // Each member card has three equal buttons
  await expect(cards.first().locator('[data-member-actions] button')).toHaveText(['No change', 'Update', 'Left household']);

  // Ana: update occupation, the changed field is marked
  await cards.filter({ hasText: 'Ana' }).getByRole('button', { name: 'Update' }).click();
  const dlg = page.locator('[data-update-dialog]');
  await dlg.getByLabel('Occupation').fill('Nurse');
  await expect(dlg.locator('[data-changed="occupation"]')).toBeVisible();
  await dlg.getByRole('button', { name: 'Save update' }).click();
  await expect(cards.filter({ hasText: 'Ana' }).locator('[data-member-changes]')).toHaveText('Changed: Occupation');

  // Ben left the barangay
  await cards.filter({ hasText: 'Ben' }).getByRole('button', { name: 'Left household' }).click();
  await page.locator('[data-left-dialog]').getByRole('radio', { name: 'Left the barangay' }).click();
  await page.locator('[data-left-dialog]').getByRole('button', { name: 'Mark as left' }).click();

  // A newborn, and adding an existing person is refused
  await page.getByRole('button', { name: 'Add member' }).click();
  const add = page.locator('[data-add-dialog]');
  await add.getByLabel('First name').fill('Ana');
  await add.getByLabel('Birth date').fill('1985-05-05');
  await add.getByRole('radio', { name: /Female/ }).click();
  await add.getByRole('radio', { name: /Daughter/ }).click();
  await add.getByRole('button', { name: 'Add member' }).click();
  await expect(add).toContainText('already on this phone');
  await add.getByLabel('First name').fill('Baby');
  await add.getByLabel('Birth date').fill(new Date().toISOString().slice(0, 10));
  await add.getByRole('button', { name: 'Add member' }).click();
  await expect(page.locator('[data-new-member]')).toContainText('Baby');

  await page.locator('[data-notice]').check();
  await page.locator('[data-save-visit]').click();
  await expect(page).toHaveURL(/\/round$/);
  await expect(count(page, 'done')).toHaveText('1');

  // One group: the three member ops and the visit share a group_id
  const ops = await page.evaluate(async () => (await window.__bhc.store.listOutbox()).map((o) => ({ k: `${o.entity}:${o.action}`, g: o.group_id })));
  const visitOps = ops.filter((o) => o.g);
  expect(visitOps.map((o) => o.k)).toEqual(['resident:update', 'resident:deactivate', 'resident:create', 'visit:create']);
  expect(new Set(visitOps.map((o) => o.g)).size).toBe(1);
  const snap = await page.evaluate(async ([round, hh]) => (await window.__bhc.store.getVisit(round, hh)).snapshot.members.map((m) => m.first_name).sort(), [ROUND.uuid, H1.uuid]);
  expect(snap).toEqual(['Ana', 'Baby']);
});

test('after the sync the visit is saved and the pending count clears', async ({ page }) => {
  await setup(page);
  await page.locator(`[data-round-household="${H2.uuid}"] a`).click();
  await page.getByRole('radio', { name: /Visited/ }).click();
  await page.locator('[data-save-visit]').click();
  await expect(page).toHaveURL(/\/round$/);
  await expect(page.locator('[data-pending-count]')).toHaveText('0', { timeout: 10000 });
  const v = await page.evaluate(async ([round, hh]) => (await window.__bhc.store.getVisit(round, hh)).sync_state, [ROUND.uuid, H2.uuid]);
  expect(v).toBe('synced');
});

// Prompts at revisit (BUILD_PLAN.md 8.5)
const dayOffset = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

test('prompts: pregnancy outcome, family planning suggestion, PhilHealth reminder, and the answer joins the update', async ({ page, context }) => {
  await session(page);
  await mockApi(page, (url) => (url.pathname === '/api/sync/pull' ? { cursor: 1, has_more: false, households: [], residents: [], rounds: [], visits: [] } : undefined));
  await openBhw(page, '/me');
  await page.evaluate(async (round) => { await window.__bhc.store.putRounds([round]); }, ROUND);
  const mom = r('c1111111-1111-4111-8111-111111111111', H1.uuid, 'Lina', 'DAUGHTER', '1995-05-05', { is_pregnant: true, lmp_date: dayOffset(300), fp_status_code: 'NA', philhealth_id: null });
  const dad = r('c2222222-2222-4222-8222-222222222222', H1.uuid, 'Pedro', 'HEAD', '1960-01-01', { sex: 'M', philhealth_id: '012345678901' });
  await seedLocal(page, { households: [{ ...H1, date_of_visit: '2026-01-01' }], residents: [mom, dad] });
  await page.reload();
  await passGate(page);
  await page.goto(`/round/${H1.uuid}`);
  await passGate(page);
  await context.setOffline(true);
  await page.getByRole('radio', { name: /Visited/ }).click();

  const lina = page.locator('[data-member-card]').filter({ hasText: 'Lina' });
  await expect(lina.locator('[data-prompt="PREGNANCY_OUTCOME"]')).toContainText('Pregnancy outcome?');
  await expect(lina.locator('[data-prompt="FP_SUGGEST_CU"]')).toBeVisible();
  await expect(lina.locator('[data-prompt="PHILHEALTH_BLANK"]')).toContainText('Ask for it');
  const pedro = page.locator('[data-member-card]').filter({ hasText: 'Pedro' });
  await expect(pedro.locator('[data-prompt]')).toHaveCount(0);

  await lina.getByRole('button', { name: 'Other outcome' }).click();
  await expect(lina.locator('[data-prompt="PREGNANCY_OUTCOME"]')).toHaveCount(0); // answered
  await lina.getByRole('button', { name: 'Set to current user' }).click();
  await expect(lina.locator('[data-member-changes]')).toHaveText('Changed: Pregnant, LMP, Family planning status');

  await page.locator('[data-save-visit]').click();
  await expect(page).toHaveURL(/\/round$/);
  const patch = await page.evaluate(async () => (await window.__bhc.store.listOutbox()).find((o) => o.entity === 'resident').payload);
  expect(patch).toEqual({ is_pregnant: false, lmp_date: null, fp_status_code: 'CU' });
});
