import { test, expect } from '@playwright/test';
import { session, mockApi, openBhw, passGate } from './helpers.js';

// Encode wizard (BUILD_PLAN.md 5.5, 7.4): four steps, saved on the phone, sent later. The API is mocked.
async function openWizard(page) {
  await session(page);
  const requests = [];
  await mockApi(page, (url, req) => { requests.push(`${req.method()} ${url.pathname}`); return undefined; });
  await openBhw(page, '/households/new');
  return requests;
}

const stepBar = (page) => page.getByRole('navigation', { name: 'Steps' });
const bar = (page) => page.locator('[data-action-bar]');

async function encodeOne(page, last, first, birth = '1985-04-12') {
  await page.getByLabel(/Notice given/).check();
  await bar(page).getByRole('button', { name: 'Next: Members' }).click();
  await page.getByLabel('Last name').fill(last);
  await page.getByLabel('First name').fill(first);
  await page.getByLabel('Date of birth').fill(birth);
  await page.getByRole('group', { name: 'Sex' }).getByRole('button', { name: 'Female' }).click();
  await bar(page).getByRole('button', { name: 'Next: Details' }).click();
  await page.getByRole('radio', { name: /^S, Single/ }).click();
  await page.getByRole('radio', { name: /^HG, HS Graduate/ }).click();
  await bar(page).getByRole('button', { name: 'Next: Review' }).click();
}

test('four steps, a step bar, and a sticky action bar', async ({ page }) => {
  await openWizard(page);
  const steps = stepBar(page).getByRole('button');
  await expect(steps).toHaveText([/1\. Household/, /2\. Members/, /3\. Details/, /4\. Review/]);
  await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');
  await expect(bar(page).getByRole('button', { name: 'Next: Members' })).toBeVisible();
  for (const b of await bar(page).getByRole('button').all()) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(48);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('there is no household number field: the server assigns it when the household syncs', async ({ page }) => {
  await openWizard(page);
  await expect(page.getByLabel('Household number')).toHaveCount(0);
});

test('Next is blocked until the step is valid, and says what to fix', async ({ page }) => {
  await openWizard(page);
  await page.getByLabel(/Notice given/).check();
  await bar(page).getByRole('button', { name: 'Next: Members' }).click();
  await bar(page).getByRole('button', { name: 'Next: Details' }).click();
  await expect(page.locator('[data-encode-wizard]')).toHaveAttribute('data-step', '2');
  await expect(stepBar(page).getByRole('button', { name: /2\. Members/ })).toContainText('to fix');
});

test('encode a household with no connection: saved on the phone, queued, nothing sent', async ({ page, context }) => {
  const requests = await openWizard(page);
  await context.setOffline(true);
  await encodeOne(page, 'Dela Cruz', 'Maria');

  const review = page.locator('[data-review]');
  await expect(review.locator('[data-review-member]')).toContainText('Dela Cruz, Maria');
  await expect(review.locator('[data-review-issues]')).toHaveCount(0);

  await bar(page).getByRole('button', { name: 'Save household' }).click();
  await expect(page.getByText('Household saved on phone').first()).toBeVisible();
  await expect(page.locator('.saved-title')).toContainText(/^PENDING-[0-9a-f]{8}$/);

  const local = await page.evaluate(async () => {
    const s = window.__bhc.store;
    const h = await s.listHouseholds();
    const rs = await s.listResidents();
    return { households: h.map((x) => [x.household_no, x.sync_state, x.zone_id]), residents: rs.map((x) => [x.last_name, x.first_name, x.relation_to_head, x.sex, x.civil_status_code, x.education_code]), ops: (await s.listOutbox()).map((o) => `${o.entity}:${o.action}`) };
  });
  expect(local.households).toHaveLength(1);
  expect(local.households[0][0]).toMatch(/^PENDING-/);
  expect(local.households[0][1]).toBe('saved');
  expect(local.residents).toEqual([['Dela Cruz', 'Maria', 'HEAD', 'F', 'S', 'HG']]);
  expect(local.ops).toEqual(['household:create', 'resident:create']);
  await expect(page.locator('[data-pending-count]')).toHaveText('2');
  expect(requests.some((r) => r.startsWith('POST /api/households'))).toBe(false);
  expect(requests.some((r) => r === 'POST /api/sync/push')).toBe(false);
  await context.setOffline(false);
});

test('a person already on the phone cannot be added twice', async ({ page }) => {
  await openWizard(page);
  await encodeOne(page, 'Reyes', 'Luisa', '1961-10-30');
  await bar(page).getByRole('button', { name: 'Save household' }).click();
  await page.getByRole('button', { name: 'Encode next household' }).click();
  await encodeOne(page, 'reyes', 'LUISA', '1961-10-30');
  await bar(page).getByRole('button', { name: 'Save household' }).click();
  await expect(page.getByText('already saved on this phone')).toBeVisible();
  expect(await page.evaluate(async () => (await window.__bhc.store.listHouseholds()).length)).toBe(1);
});

test('review lists what is missing and jumps to it', async ({ page }) => {
  await openWizard(page);
  await stepBar(page).getByRole('button', { name: /4\. Review/ }).click();
  const issues = page.locator('[data-review-issues]');
  await expect(issues).toBeVisible();
  await issues.getByRole('button').first().click();
  await expect(page.locator('[data-encode-wizard]')).not.toHaveAttribute('data-step', '4');
});

test('the draft is kept on every change', async ({ page }) => {
  await openWizard(page);
  await page.getByLabel(/Notice given/).check();
  await bar(page).getByRole('button', { name: 'Next: Members' }).click();
  await page.getByLabel('Last name').fill('Santos');
  await page.reload();
  await passGate(page);
  await stepBar(page).getByRole('button', { name: /2\. Members/ }).click();
  await expect(page.getByLabel('Last name')).toHaveValue('Santos');
});

test('the privacy notice is on the first screen, and Next waits for Notice given', async ({ page }) => {
  await openWizard(page);
  await expect(page.locator('[data-privacy-step]')).toContainText('Read this to the household first');
  await expect(page.locator('[data-privacy-step]')).toContainText('Data Privacy Act of 2012');
  await bar(page).getByRole('button', { name: 'Next: Members' }).click();
  await expect(page.locator('[data-encode-wizard]')).toHaveAttribute('data-step', '1');
  await expect(page.getByRole('alert').filter({ hasText: 'tick Notice given' })).toBeVisible();
  await page.getByLabel(/Notice given/).check();
  await expect(page.getByLabel(/Notice given on \d{4}-\d{2}-\d{2}/)).toBeChecked();
  await bar(page).getByRole('button', { name: 'Next: Members' }).click();
  await expect(page.locator('[data-encode-wizard]')).toHaveAttribute('data-step', '2');
});

test('the date the notice was given is saved on the household and queued with it', async ({ page, context }) => {
  await openWizard(page);
  await context.setOffline(true);
  await encodeOne(page, 'Dela Cruz', 'Maria');
  await bar(page).getByRole('button', { name: 'Save household' }).click();
  await expect.poll(async () => page.evaluate(async () => (await window.__bhc.store.listHouseholds())[0]?.notice_given_on)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  const op = await page.evaluate(async () => (await window.__bhc.store.listOutbox()).find((o) => o.entity === 'household').payload);
  expect(op.notice_given_on).toBe(op.date_of_visit);
});
