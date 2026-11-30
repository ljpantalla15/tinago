import { test, expect } from '@playwright/test';
import { session, mockApi, openBhw, passGate, seedLocal } from './helpers.js';

// Request log (BUILD_PLAN.md 13.5). The API is mocked.
const H = { uuid: '11111111-1111-4111-8111-111111111111', zone_id: 1, household_no: '202611-BHCT-00012', date_of_visit: '2026-11-03', row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced' };
const R = { uuid: 'a1111111-1111-4111-8111-111111111111', household_uuid: H.uuid, last_name: 'Reyes', first_name: 'Ana', relation_to_head: 'HEAD', birth_date: '1985-05-05', sex: 'F', civil_status_code: 'M', education_code: 'HG', is_pregnant: false, is_pwd: false, row_version: 1, is_active: true, updated_at: 'x', sync_state: 'synced', medical_conditions: [] };

test('a BHW logs a removal request after a confirmation, and marks another request done', async ({ page }) => {
  await session(page);
  const log = [{ uuid: 'q-open', kind: 'ACCESS', status: 'OPEN', requester_name: 'Ben Reyes', details: 'Wants a copy', outcome: null, received_on: '2026-11-29', handled_at: null, resident: { id: 9, uuid: 'x', last_name: 'Reyes', first_name: 'Ben', household_no: '202611-BHCT-00012', is_active: true } }];
  const sent = { post: null, patch: null };
  await mockApi(page, (url, req) => {
    if (url.pathname === '/api/requests' && req.method() === 'POST') {
      sent.post = req.postDataJSON();
      log.unshift({ uuid: 'q-new', kind: sent.post.kind, status: 'DONE', requester_name: sent.post.requester_name, details: null, outcome: 'Resident deactivated. The record is kept as inactive.', received_on: '2026-11-30', handled_at: 'x', resident: { id: 1, uuid: R.uuid, last_name: 'Reyes', first_name: 'Ana', household_no: H.household_no, is_active: false } });
      return log[0];
    }
    if (url.pathname.startsWith('/api/requests/') && req.method() === 'PATCH') { sent.patch = req.postDataJSON(); Object.assign(log[log.length - 1], { status: 'DONE', outcome: sent.patch.outcome }); return log[log.length - 1]; }
    if (url.pathname === '/api/requests') return { items: log, total: log.length };
    return undefined;
  });
  await openBhw(page, '/me');
  await seedLocal(page, { households: [H], residents: [R] });
  await page.reload();
  await passGate(page);
  await page.getByRole('button', { name: /Data requests/ }).click();
  await expect(page.locator('[data-request="q-open"]')).toContainText('Wants to see their data');

  await page.getByLabel('Find the resident').fill('rey');
  await page.getByRole('button', { name: /Reyes, Ana/ }).click();
  await expect(page.locator('[data-picked]')).toHaveText('Reyes, Ana');
  await page.getByRole('radio', { name: 'Remove my data' }).click();
  await page.getByLabel('Who is asking').fill('Ana Reyes');
  await page.getByRole('button', { name: 'Log request' }).click();
  await expect(page.locator('[data-confirm-removal]')).toContainText('Data subject request');
  expect(sent.post).toBeNull(); // nothing is sent before the confirmation
  await page.getByRole('button', { name: 'Remove from active list' }).click();
  await expect.poll(() => sent.post?.kind).toBe('REMOVE');
  expect(sent.post).toMatchObject({ resident_uuid: R.uuid, requester_name: 'Ana Reyes' });
  await expect(page.locator('[data-request="q-new"]')).toContainText('Done.');

  await page.locator('[data-request="q-open"]').getByRole('button', { name: 'Mark done' }).click();
  await page.getByLabel('What was done').fill('Printed his form');
  await page.locator('[data-finish-dialog]').getByRole('button', { name: 'Mark done' }).click();
  await expect.poll(() => sent.patch?.outcome).toBe('Printed his form');
  await expect(page.locator('[data-request="q-open"]')).toContainText('What was done: Printed his form');
});

test('the request screen says it needs a connection when offline', async ({ page, context }) => {
  await session(page);
  await mockApi(page);
  await openBhw(page, '/me');
  await page.getByRole('button', { name: /Data requests/ }).click();
  await context.setOffline(true);
  await expect(page.getByText('Requests need a connection')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log request' })).toBeDisabled();
});
