import { test, expect } from '@playwright/test';
import { mockApi, passGate, ADMIN, BHW } from './helpers.js';

// First-run tour (BUILD_PLAN.md 5.13). The API is mocked, so this runs without the stack.
async function signIn(page, user, { seen = false } = {}) {
  await page.addInitScript(([u, seenFlag]) => {
    sessionStorage.setItem('bhc_token', 't');
    sessionStorage.setItem('bhc_user', JSON.stringify(u));
    localStorage.setItem(`bhc.privacy.ack.${u.id}`, '1');
    localStorage.setItem('bhc.e2e', '1');
    if (seenFlag) localStorage.setItem(`bhc.tour.seen.${u.id}`, '1');
  }, [user, seen]);
  const calls = [];
  await mockApi(page, (url, req) => {
    if (url.pathname === '/api/me/tour') { calls.push(req.method()); return { tour_seen_at: '2026-11-30T00:00:00.000Z' }; }
    return undefined;
  });
  return calls;
}

test('BHW sees six steps, visits first, on first sign-in, once, and the server is told', async ({ page }) => {
  const calls = await signIn(page, BHW);
  await page.goto('/');
  await passGate(page);
  const card = page.locator('[data-tour-card]');
  await expect(card).toBeVisible();
  await expect(card).toBeFocused();
  await expect(card.locator('[data-tour-count]')).toHaveText('Step 1 of 6');
  await expect(card.getByRole('heading', { name: 'Visit households' })).toBeVisible();
  for (let i = 2; i <= 6; i += 1) {
    await card.locator('[data-tour-next]').click();
    await expect(card.locator('[data-tour-count]')).toHaveText(`Step ${i} of 6`);
  }
  await card.locator('[data-tour-back]').click();
  await expect(card.locator('[data-tour-count]')).toHaveText('Step 5 of 6');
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
  await expect(card.locator('[data-tour-count]')).toHaveText('Step 1 of 6');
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

test('on a phone the first step shows the Visit households button, not hidden behind the card', async ({ page, viewport }) => {
  test.skip(viewport.width >= 768, 'wider screens point at the menu');
  await signIn(page, BHW, { seen: true });
  await page.goto('/');
  await passGate(page);
  await page.evaluate(async (r) => { await window.__bhc.store.putRounds([r]); await window.__bhc.engine.refresh(); },
    { uuid: '33333333-3333-4333-8333-333333333333', name: '2027 Q1', round_type: 'QUARTERLY', starts_on: '2027-01-01', ends_on: '2027-03-31', status: 'OPEN', zone_ids: [1] });
  await page.reload();
  await passGate(page);
  const target = page.getByRole('link', { name: 'Visit households' });
  await expect(target).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('bhc_tour_replay')));
  await expect(target).toHaveAttribute('data-tour-current', '');
  await expect.poll(() => target.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  })).toBe(true);
});
