import { test, expect } from '@playwright/test';

test('app loads and Google Sans is the font that renders', async ({ page }) => {
  await page.goto('/login');
  await expect(page.locator('#root')).not.toBeEmpty();
  const font = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(font).toContain('Google Sans');
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('700 16px "Google Sans"'))).toBe(true);
});
