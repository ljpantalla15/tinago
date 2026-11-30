import { test, expect } from '@playwright/test';
import { passGate } from './helpers.js';

// PWA shell (BUILD_PLAN.md section 6): manifest, icons, service worker, and offline reload.
test.describe('PWA', () => {
  test('manifest has the name, standalone display, and three icons that load', async ({ page, request, baseURL }) => {
    await page.goto('/login');
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBeTruthy();
    const manifest = await (await request.get(new URL(href, baseURL).toString())).json();
    expect(manifest).toMatchObject({
      name: 'Barangay Tinago Health Center',
      short_name: 'BHC Tinago',
      display: 'standalone',
      orientation: 'portrait',
      start_url: '/',
      theme_color: '#13307F',
    });
    const sizes = manifest.icons.map((i) => `${i.sizes}${i.purpose ? ` ${i.purpose}` : ''}`);
    expect(sizes).toEqual(['192x192', '512x512', '512x512 maskable']);
    for (const icon of manifest.icons) {
      const res = await request.get(new URL(icon.src, baseURL).toString());
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toContain('image/png');
    }
  });

  test('the app shell renders offline after a reload', async ({ page, context }) => {
    await page.goto('/login');
    await page.evaluate(() => navigator.serviceWorker.ready);
    // The worker takes control on the next navigation.
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Barangay Tinago Health Center' })).toBeVisible();
    await expect(page.getByLabel('Username')).toBeVisible();
    await context.setOffline(false);
  });

  test('a signed-in phone opens offline on the shell, shows Offline, and the PIN unlocks the data without a connection', async ({ page, context }) => {
    await page.addInitScript(() => {
      sessionStorage.setItem('bhc_token', 't');
      sessionStorage.setItem('bhc_user', JSON.stringify({ id: 2, username: 'bhw1', full_name: 'Demo BHW One', role: 'BHW', zone_ids: [1] }));
      localStorage.setItem('bhc.privacy.ack.2', '1');
      localStorage.setItem('bhc.tour.seen.2', '1');
    });
    await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: [], total: 0 }) }));
    await page.goto('/me');
    await passGate(page); // first time on this phone: choose the PIN
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('[data-sync-badge]')).toHaveAttribute('data-sync-badge', 'offline');
    await passGate(page); // offline: the PIN opens the local data
    await expect(page.locator('[data-me-name]')).toHaveText('Demo BHW One');
    await context.setOffline(false);
  });

  test('API data is not cached by the service worker, auth calls are network only', async ({ page }) => {
    await page.goto('/login');
    await page.evaluate(() => navigator.serviceWorker.ready);
    const names = await page.evaluate(() => caches.keys());
    expect(names.some((n) => n.includes('precache'))).toBe(true);
    // Nothing from /api is in any cache.
    const apiEntries = await page.evaluate(async () => {
      const out = [];
      for (const n of await caches.keys()) for (const req of await (await caches.open(n)).keys()) if (new URL(req.url).pathname.startsWith('/api/')) out.push(req.url);
      return out;
    });
    expect(apiEntries).toEqual([]);
  });
});
