import { test, expect } from '@playwright/test';
import { session, mockApi, openBhw } from './helpers.js';

// Conflict spec: the same field changed on the phone and on the server (BUILD_PLAN.md 7.7). A person decides.
async function setup(page) {
  await session(page);
  await mockApi(page, (url, req) => {
    if (url.pathname !== '/api/sync/push') return undefined;
    return { results: req.postDataJSON().ops.map((o) => (o.action === 'update'
      ? { op_id: o.op_id, status: 'conflict', row_version: 3, conflicts: [{ field: 'occupation', mine: 'Mason', server: 'Vendor' }] }
      : { op_id: o.op_id, status: 'applied', row_version: 2, ...(o.entity === 'household' ? { household_no: '202611-BHCT-00042' } : {}) })) };
  });
  await openBhw(page, '/me');
  await page.evaluate(() => window.__bhc.setup('123456'));
  await page.evaluate(async () => {
    const { newHouseholdChange, updateResidentChange } = window.__bhc.ops;
    const c = newHouseholdChange({ zone_id: 1, date_of_visit: '2026-11-30' }, [{ last_name: 'Cruz', first_name: 'Ana', relation_to_head: 'HEAD', birth_date: '1990-01-01', sex: 'F', civil_status_code: 'M', education_code: 'HG', medical_conditions: [] }]);
    await window.__bhc.store.commitChange(c);
    await window.__bhc.engine.run();
    const r = await window.__bhc.store.getResident(c.residents[0].uuid);
    await window.__bhc.store.commitChange(updateResidentChange(r, { occupation: 'Mason' }));
    await window.__bhc.engine.run();
  });
}

test('a conflict shows both values and Keep mine sends my value again', async ({ page }) => {
  await setup(page);
  await expect(page.getByText('1 record needs your check.')).toBeVisible();
  await page.getByRole('button', { name: /Needs attention/ }).click();
  const card = page.locator('[data-attention-item="conflict"]');
  await expect(card.locator('[data-mine]')).toHaveText('Mason');
  await expect(card.locator('[data-server]')).toHaveText('Vendor');
  await card.getByRole('button', { name: 'Keep mine' }).click();
  await expect(page.getByText('Nothing needs your check')).toBeVisible();
  const queued = await page.evaluate(async () => (await window.__bhc.store.listOutbox()).map((o) => [o.action, o.base_version, o.payload.occupation]));
  expect(queued).toEqual([['update', 3, 'Mason']]);
});

test('Keep server takes the server value and queues nothing', async ({ page }) => {
  await setup(page);
  await page.goto('/attention');
  await page.locator('#gate-pin').fill('123456');
  await page.getByRole('button', { name: /Unlock/ }).click();
  await page.locator('[data-attention-item="conflict"]').getByRole('button', { name: 'Keep server' }).click();
  await expect(page.getByText('Nothing needs your check')).toBeVisible();
  const state = await page.evaluate(async () => {
    const [r] = await window.__bhc.store.listResidents();
    return [r.occupation, r.sync_state, await window.__bhc.store.outboxCount()];
  });
  expect(state).toEqual(['Vendor', 'synced', 0]);
});
