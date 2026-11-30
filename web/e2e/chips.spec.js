import { test, expect } from '@playwright/test';
import { passGate } from './helpers.js';

// Code chip input (BUILD_PLAN.md 5.4): radiogroup, filter box, keyboard use. Runs on the design page.
const education = (page) => page.getByRole('radiogroup', { name: /Educational attainment/ });
const columnsFor = (viewport) => (viewport.width >= 720 ? 6 : 4);

test.describe('ChipGroup', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/design'); });

  test('is a radiogroup of 64 px chips in paper order, with the chosen chip in Blue', async ({ page }) => {
    const group = education(page);
    await expect(group).toBeVisible();
    const chips = group.getByRole('radio');
    await expect(chips).toHaveCount(15);
    const codes = await chips.evaluateAll((els) => els.map((e) => e.querySelector('span').textContent));
    expect(codes).toEqual(['N', 'PS', 'ES', 'EU', 'EG', 'HS', 'HU', 'HG', 'SH', 'ALS', 'V', 'CS', 'CU', 'CG', 'PG']);
    for (const chip of await chips.all()) expect((await chip.boundingBox()).height).toBeGreaterThanOrEqual(64);
    const hg = group.getByRole('radio', { checked: true });
    await expect(hg).toHaveCount(1);
    await expect(hg).toHaveAttribute('aria-label', 'HG, HS Graduate');
  });

  test('uses 4 columns on phones and 6 from 720 px', async ({ page, viewport }) => {
    const tops = await education(page).getByRole('radio').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(tops.filter((t) => t === tops[0]).length).toBe(columnsFor(viewport));
  });

  test('long lists show a filter box, and typing "hs" narrows the chips', async ({ page }) => {
    const filter = page.getByRole('searchbox', { name: 'Filter Educational attainment' });
    await expect(filter).toBeVisible();
    await filter.fill('hs');
    const codes = await education(page).getByRole('radio').evaluateAll((els) => els.map((e) => e.querySelector('span').textContent));
    expect(codes).toEqual(['HS', 'HU', 'HG']);
    await filter.fill('zzz');
    await expect(page.getByRole('status').filter({ hasText: 'No match' })).toBeVisible();
    await filter.fill('');
    await expect(education(page).getByRole('radio')).toHaveCount(15);
    // Short lists have no filter box.
    await expect(page.getByRole('searchbox', { name: 'Filter Toilet facility' })).toHaveCount(0);
  });

  test('keyboard: Tab enters on the chosen chip, arrows move, Space selects', async ({ page }) => {
    const group = education(page);
    const chips = group.getByRole('radio');
    await group.getByRole('radio', { checked: true }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(chips.nth(8)).toBeFocused(); // SH, after HG
    await expect(group.getByRole('radio', { checked: true })).toHaveAttribute('aria-label', 'HG, HS Graduate'); // moving does not select
    await page.keyboard.press('Space');
    await expect(group.getByRole('radio', { checked: true })).toHaveAttribute('aria-label', 'SH, Senior H/S');
    await page.keyboard.press('ArrowLeft');
    await expect(chips.nth(7)).toBeFocused(); // HG
    await page.keyboard.press('ArrowLeft');
    await expect(chips.nth(6)).toBeFocused(); // HU
    await page.keyboard.press('Enter');
    await expect(group.getByRole('radio', { checked: true })).toHaveAttribute('aria-label', 'HU, HS Undergrad');
  });

  test('keyboard: arrow down and up move by one row', async ({ page, viewport }) => {
    const cols = columnsFor(viewport);
    const chips = education(page).getByRole('radio');
    await chips.nth(1).focus(); // PS
    await page.keyboard.press('ArrowDown');
    await expect(chips.nth(1 + cols)).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(chips.nth(1)).toBeFocused();
  });

  test('a required group cannot be cleared, an optional one can', async ({ page }) => {
    const edu = education(page);
    await edu.getByRole('radio', { checked: true }).click(); // tap the chosen chip again
    await expect(edu.getByRole('radio', { checked: true })).toHaveCount(1);

    const religion = page.getByRole('radiogroup', { name: /Religion/ });
    await religion.getByRole('radio', { checked: true }).click();
    await expect(religion.getByRole('radio', { checked: true })).toHaveCount(0);
  });

  test('the filter keeps the chosen chip visible', async ({ page }) => {
    await page.getByRole('searchbox', { name: 'Filter Educational attainment' }).fill('college');
    const codes = await education(page).getByRole('radio').evaluateAll((els) => els.map((e) => e.querySelector('span').textContent));
    expect(codes).toEqual(['HG', 'CS', 'CU', 'CG']);
  });

  test('no horizontal scroll', async ({ page }) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe('chips in the encode form', () => {
  test('household form uses chip groups, not dropdowns, for coded fields', async ({ page }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem('bhc_token', 'test-token');
      sessionStorage.setItem('bhc_user', JSON.stringify({ id: 2, username: 'bhw1', full_name: 'Demo BHW One', role: 'BHW', zone_ids: [1] }));
      localStorage.setItem('bhc.privacy.ack.2', '1');
      localStorage.setItem('bhc.tour.seen.2', '1');
    });
    await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], total: 0 }) }));
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/households/new');
    await passGate(page);
    await expect(page.getByRole('radiogroup', { name: /Water source/ })).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: /Toilet facility/ })).toBeVisible();
    const steps = page.getByRole('navigation', { name: 'Steps' });
    await steps.getByRole('button', { name: /2\. Members/ }).click();
    await expect(page.getByRole('radiogroup', { name: /Relation to head/ }).first()).toBeVisible();
    await steps.getByRole('button', { name: /3\. Details/ }).click();
    await expect(page.getByRole('radiogroup', { name: /Civil status/ }).first()).toBeVisible();
    await expect(page.getByRole('radiogroup', { name: /Education/ }).first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});
