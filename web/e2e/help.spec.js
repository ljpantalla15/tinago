import { test, expect } from '@playwright/test';
import { session, mockApi, openBhw, ADMIN } from './helpers.js';

// Help page (BUILD_PLAN.md 5.13). The API is mocked, so this runs without the stack.
test('BHW sees the field topics and none of the Admin ones', async ({ page }) => {
  await session(page);
  await mockApi(page);
  await openBhw(page, '/help');
  const root = page.locator('[data-help-page]');
  await expect(root.getByRole('heading', { name: 'Help', level: 1 })).toBeVisible();
  await expect(root.locator('[data-help-topic="add-household"]')).toBeVisible();
  await expect(root.locator('[data-help-topic="work-offline"] li').first()).toBeVisible();
  await expect(root.locator('[data-help-topic="manage-users"]')).toHaveCount(0);
});

test('Help opens from the Me screen', async ({ page }) => {
  await session(page);
  await mockApi(page);
  await openBhw(page, '/me');
  await page.getByRole('button', { name: /^Help/ }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.locator('[data-help-page]')).toBeVisible();
});

test('Admin sees the Admin topics', async ({ page }) => {
  await session(page, ADMIN);
  await mockApi(page);
  await page.goto('/help');
  const root = page.locator('[data-help-page]');
  await expect(root.locator('[data-help-topic="manage-users"]')).toBeVisible();
  await expect(root.locator('[data-help-topic="add-household"]')).toHaveCount(0);
});
