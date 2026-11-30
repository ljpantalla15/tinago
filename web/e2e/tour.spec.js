import { test, expect } from '@playwright/test';
import { mockApi, passGate, ADMIN, BHW } from './helpers.js';

// First-run tour (BUILD_PLAN.md 5.13). The API is mocked, so this runs without the stack.
async function signIn(page, user, { seen = false } = {}) {
  await page.addInitScript(([u, seenFlag]) => {
    sessionStorage.setItem('bhc_token', 't');
    sessionStorage.setItem('bhc_user', JSON.stringify(u));
    localStorage.setItem(`bhc.privacy.ack.${u.id}`, '1');
    if (seenFlag) localStorage.setItem(`bhc.tour.seen.${u.id}`, '1');
  }, [user, seen]);
  const calls = [];
  await mockApi(page, (url, req) => {
    if (url.pathname === '/api/me/tour') { calls.push(req.method()); return { tour_seen_at: '2026-11-30T00:00:00.000Z' }; }
    return undefined;
  });
  return calls;
}

test('BHW sees five steps on first sign-in, once, and the server is told', async ({ page }) => {
  const calls = await signIn(page, BHW);
  await page.goto('/');
  await passGate(page);
  const card = page.locator('[data-tour-card]');
  await expect(card).toBeVisible();
  await expect(card).toBeFocused();
  await expect(card.locator('[data-tour-count]')).toHaveText('Step 1 of 5');
  for (let i = 2; i <= 5; i += 1) {
    await card.locator('[data-tour-next]').click();
    await expect(card.locator('[data-tour-count]')).toHaveText(`Step ${i} of 5`);
  }
  await card.locator('[data-tour-back]').click();
  await expect(card.locator('[data-tour-count]')).toHaveText('Step 4 of 5');
  await card.locator('[data-tour-next]').click();
  await card.locator('[data-tour-done]').click();
  await expect(card).toHaveCount(0);
  expect(calls).toEqual(['PATCH']);

  await page.reload();
  await passGate(page);
  await expect(page.locator('[data-app-shell]')).toBeVisible();
  await expect(page.locator('[data-tour-card]')).toHaveCount(0);
});

test('skip closes the tour and Replay tour opens it again without another server call', async ({ page }) => {
  const calls = await signIn(page, BHW);
  await page.goto('/me');
  await passGate(page);
  const card = page.locator('[data-tour-card]');
  await card.locator('[data-tour-skip]').click();
  await expect(card).toHaveCount(0);
  expect(calls).toEqual(['PATCH']);

  await page.getByRole('button', { name: /^Replay tour/ }).click();
  await expect(card).toBeVisible();
  await expect(card.locator('[data-tour-count]')).toHaveText('Step 1 of 5');
  await page.keyboard.press('Escape');
  await expect(card).toHaveCount(0);
  expect(calls).toEqual(['PATCH']);
});

test('a phone that already saw the tour does not show it', async ({ page }) => {
  await signIn(page, BHW, { seen: true });
  await page.goto('/');
  await passGate(page);
  await expect(page.locator('[data-app-shell]')).toBeVisible();
  await expect(page.locator('[data-tour-card]')).toHaveCount(0);
});

test('Admin gets the four Admin steps', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/users');
  const card = page.locator('[data-tour-card]');
  await expect(card.locator('[data-tour-count]')).toHaveText('Step 1 of 4');
  await expect(card.getByRole('heading', { name: 'Lists' })).toBeVisible();
});

test('the tour still works offline', async ({ page, context }) => {
  await signIn(page, BHW);
  await page.goto('/');
  await passGate(page);
  await expect(page.locator('[data-tour-card]')).toBeVisible();
  await context.setOffline(true);
  await page.locator('[data-tour-card] [data-tour-skip]').click();
  await expect(page.locator('[data-tour-card]')).toHaveCount(0);
  await page.reload().catch(() => {});
});
