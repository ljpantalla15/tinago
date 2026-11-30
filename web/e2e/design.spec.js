import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Design review gate (BUILD_PLAN.md 5.12). Saves 360 x 800 screenshots to docs/design/.
const OUT = path.resolve(import.meta.dirname, '../../docs/design');
const SCREENS = ['round', 'households', 'lists', 'me'];

test.describe('login screen', () => {
  test.skip(({ viewport }) => viewport.width !== 360, 'Screenshot is taken at 360 x 800 only');
  test('shows the center name, no course text, and saves a screenshot', async ({ page }) => {
    fs.mkdirSync(OUT, { recursive: true });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Barangay Tinago Health Center' })).toBeVisible();
    const text = await page.locator('body').innerText();
    expect(text).not.toMatch(/MIS|Tago\b|academic|fictional/i);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: path.join(OUT, 'phone-login.png') });
  });
});

test.describe('design page', () => {
  test.skip(({ viewport }) => viewport.width !== 360, 'Screenshots are taken at 360 x 800 only');

  test.beforeAll(() => fs.mkdirSync(OUT, { recursive: true }));

  test('overview shows tokens, chips, sync states, and the icon map', async ({ page }) => {
    await page.goto('/design');
    await expect(page.getByRole('heading', { name: 'Design review' })).toBeVisible();
    for (const id of ['tokens', 'chips', 'cards', 'sync', 'components', 'icons', 'screens']) {
      await expect(page.locator(`#${id}`)).toBeVisible();
    }
    for (const label of ['Saved on phone', 'Sending', 'Synced', 'Needs your check']) {
      await expect(page.locator(`[data-sync-state]`).filter({ hasText: label }).first()).toBeVisible();
    }
    // The selected chip is Blue; chips are 64 px tall.
    const selected = page.getByRole('radio', { checked: true }).first();
    await expect(selected).toHaveCSS('background-color', 'rgb(19, 48, 127)');
    expect((await selected.boundingBox()).height).toBeGreaterThanOrEqual(64);
    // No horizontal scroll at 360 px.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: path.join(OUT, 'design-overview.png'), fullPage: true });
  });

  for (const screen of SCREENS) {
    test(`${screen} screen fits 360 px and keeps 48 px tap targets`, async ({ page }) => {
      await page.goto(`/design/${screen}`);
      await expect(page.locator(`[data-phone-screen="${screen}"]`)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      const small = await page.evaluate(() => [...document.querySelectorAll('button, a, input')]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.height < 47.5 || r.width < 47.5) && !el.closest('[role="tablist"]'); })
        .map((el) => `${el.tagName} ${el.textContent.trim().slice(0, 20)} ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`));
      expect(small, `controls under 48 px: ${small.join('; ')}`).toEqual([]);
      await page.screenshot({ path: path.join(OUT, `phone-${screen}.png`), fullPage: false });
    });
  }
});
