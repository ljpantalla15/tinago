import { test, expect } from '@playwright/test';
import { session, mockApi, passGate } from './helpers.js';

async function start(page, handler) {
  await session(page);
  await mockApi(page, handler);
  await page.goto('/me');
  await passGate(page);
  await page.evaluate(() => window.__bhc.encode({ zone_id: 1, date_of_visit: '2026-11-30' }, []));
}
const reopen = async (page) => { await page.evaluate(() => window.__bhc.store.lock()); await page.reload(); };

test('5 wrong PINs wipe the phone and ask for an online login', async ({ page }) => {
  await start(page, (url) => (url.pathname === '/api/sync/push' ? { results: [] } : undefined));
  await reopen(page);
  const gate = page.locator('[data-local-gate]');
  for (let i = 4; i >= 1; i -= 1) {
    await page.locator('#gate-pin').fill('000000');
    await gate.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.getByText(`${i} ${i === 1 ? 'try' : 'tries'} left`)).toBeVisible();
  }
  await page.locator('#gate-pin').fill('000000');
  await gate.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.locator('[data-local-stop]')).toContainText('wrong too many times');
  const left = await page.evaluate(async () => [await window.__bhc.store.db.households.count(), await window.__bhc.store.outboxCount()]);
  expect(left).toEqual([0, 1]);
});

test('a revoked device wipes its data on the next contact', async ({ page }) => {
  await start(page, (url) => (url.pathname === '/api/sync/push' ? { results: [] } : undefined));
  await page.evaluate(() => window.__bhc.engine.run()); // let the first sync finish so the next run is a new one
  await page.unroute('**/api/**');
  await page.route('**/api/**', (route) => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 'device_revoked', message: 'This device was revoked.' } }) }));
  await page.evaluate(() => window.__bhc.engine.run());
  await expect(page.locator('[data-local-stop]')).toContainText('removed by an Admin');
  expect(await page.evaluate(async () => [await window.__bhc.store.db.households.count(), await window.__bhc.store.outboxCount()])).toEqual([0, 0]);
});

test('logout with unsent changes warns first', async ({ page }) => {
  await start(page, (url) => (url.pathname === '/api/sync/push' ? { results: [] } : undefined));
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.locator('[data-logout-warning]')).toBeVisible();
  await page.getByRole('button', { name: 'Stay signed in' }).click();
  expect(await page.evaluate(() => window.__bhc.store.outboxCount())).toBe(1);
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.getByRole('button', { name: 'Log out and remove' }).click();
  await expect(page).toHaveURL(/\/login/);
});
