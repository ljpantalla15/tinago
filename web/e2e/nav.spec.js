import { test, expect } from '@playwright/test';
import { passGate } from './helpers.js';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(import.meta.dirname, '../../docs/design');

// App shell navigation (BUILD_PLAN.md 5.3). The API is mocked, so this runs without the stack.
const USERS = {
  BHW: { id: 2, username: 'bhw1', full_name: 'Demo BHW One', role: 'BHW', zone_ids: [1] },
  ADMIN: { id: 1, username: 'admin1', full_name: 'Demo Administrator', role: 'ADMIN', zone_ids: [] },
};

async function signIn(page, role) {
  const user = USERS[role];
  await page.addInitScript(([u]) => {
    sessionStorage.setItem('bhc_token', 'test-token');
    sessionStorage.setItem('bhc_user', JSON.stringify(u));
    for (const k of Object.keys(localStorage)) localStorage.removeItem(k);
    localStorage.setItem(`bhc.privacy.ack.${u.id}`, '1');
    localStorage.setItem(`bhc.tour.seen.${u.id}`, '1');
  }, [user]);
  await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], total: 0 }) }));
}

const isPhone = (viewport) => viewport.width < 768;

test.describe('BHW shell', () => {
  test('phone shows five bottom tabs and the sync badge; desktop shows a left menu', async ({ page, viewport }) => {
    await signIn(page, 'BHW');
    await page.goto('/');
    await passGate(page);
    const badge = page.locator('[data-sync-badge]');
    await expect(badge).toBeVisible();
    await expect(badge).toContainText(/Online|Offline/);
    await expect(page.locator('[data-pending-count]')).toHaveText('0');

    if (isPhone(viewport)) {
      const nav = page.locator('[data-bottom-nav]');
      await expect(nav).toBeVisible();
      await expect(nav.getByRole('link')).toHaveText(['Home', 'Households', 'Residents', 'Lists', 'Me']);
      await expect(page.getByRole('banner').getByRole('link', { name: 'Add household' })).toBeVisible();
      await expect(page.locator('[data-side-nav]')).toBeHidden();
      // Every tab is a 48 px or larger target.
      for (const link of await nav.getByRole('link').all()) {
        expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(48);
      }
      await nav.getByRole('link', { name: 'Residents' }).click();
      await expect(page).toHaveURL(/\/residents$/);
      await nav.getByRole('link', { name: 'Lists' }).click();
      await expect(page).toHaveURL(/\/masterlists$/);
      await expect(page.locator('[data-screen-title]')).toHaveText('Lists');
      await nav.getByRole('link', { name: 'Me', exact: true }).click();
      await expect(page).toHaveURL(/\/me$/);
      await expect(page.locator('[data-me-name]')).toHaveText('Demo BHW One');
    } else {
      await expect(page.locator('[data-bottom-nav]')).toBeHidden();
      const side = page.locator('[data-side-nav]');
      await expect(side).toBeVisible();
      await expect(page.getByRole('banner').getByRole('link', { name: 'Add household' })).toBeVisible();
      await expect(side.getByRole('link', { name: 'Round' })).toBeVisible();
      await side.getByRole('link', { name: 'Lists' }).click();
      await expect(page).toHaveURL(/\/masterlists$/);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('badge opens Me, and Offline shows when the connection drops', async ({ page, context }) => {
    await signIn(page, 'BHW');
    await page.goto('/');
    await passGate(page);
    await context.setOffline(true);
    await expect(page.locator('[data-sync-badge]')).toHaveAttribute('data-sync-badge', 'offline');
    await expect(page.locator('[data-sync-badge]')).toContainText('Offline');
    await page.locator('[data-sync-badge]').click();
    await expect(page).toHaveURL(/\/me$/);
    await context.setOffline(false);
    await expect(page.locator('[data-sync-badge]')).toHaveAttribute('data-sync-badge', 'online');
  });
});

test.describe('Admin shell', () => {
  test('desktop left menu lists the seven admin screens; phone uses a menu sheet', async ({ page, viewport }) => {
    await signIn(page, 'ADMIN');
    await page.goto('/users');
    await expect(page.locator('[data-bottom-nav]')).toHaveCount(0);
    const names = ['Rounds', 'Households', 'Residents', 'Lists', 'Users', 'Devices', 'Audit'];
    if (isPhone(viewport)) {
      await expect(page.locator('[data-side-nav]')).toBeHidden();
      await page.getByRole('button', { name: 'Open menu' }).click();
      const menu = page.getByRole('navigation', { name: 'Menu' });
      for (const n of names) await expect(menu.getByRole('link', { name: n })).toBeVisible();
      await menu.getByRole('link', { name: 'Audit' }).click();
      await expect(page).toHaveURL(/\/audit$/);
    } else {
      const side = page.locator('[data-side-nav]');
      for (const n of names) await expect(side.getByRole('link', { name: n })).toBeVisible();
      await side.getByRole('link', { name: 'Devices' }).click();
      await expect(page).toHaveURL(/\/devices$/);
      await expect(page.getByText('Devices is not available yet')).toBeVisible();
      fs.mkdirSync(OUT, { recursive: true });
      await page.screenshot({ path: path.join(OUT, 'shell-admin-desktop.png') });
    }
  });
});
