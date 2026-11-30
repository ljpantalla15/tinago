import { test, expect } from '@playwright/test';
import { session, mockApi, openBhw, passGate } from './helpers.js';

// Hosting config (BUILD_PLAN.md 11.12). These run against scripts/vercel-mirror.mjs, which applies web/vercel.json to dist/:
//   npm run build && MIRROR_STUB_API=1 node scripts/vercel-mirror.mjs &
//   HOSTING_MIRROR=1 BASE_URL=http://127.0.0.1:4180 npx playwright test
test.skip(!process.env.HOSTING_MIRROR, 'needs the Vercel mirror (see the comment above)');

test('/api/* goes to the API project with path and query kept, and pages fall back to the app', async ({ request }) => {
  const api = await request.get('/api/sync/pull?since=7&limit=50');
  expect(api.status()).toBe(200);
  expect(await api.json()).toEqual({ upstream: 'https://bhc-api.vercel.app', path: '/api/sync/pull', query: '?since=7&limit=50', method: 'GET' });
  const post = await request.post('/api/auth/login', { data: {} });
  expect((await post.json()).method).toBe('POST');

  for (const p of ['/me', '/households/abc', '/print/household/blank']) {
    const res = await request.get(p);
    expect(res.status(), p).toBe(200);
    expect(await res.text(), p).toContain('<div id="root">');
  }
  expect((await request.get('/assets/missing-file.js')).status()).toBe(404);
  expect((await request.get('/icons/missing.png')).status()).toBe(404);
});

test('headers: security on every page, no-cache for the service worker and manifest, immutable for assets', async ({ request, page }) => {
  const home = await request.get('/me');
  const h = home.headers();
  expect(h['strict-transport-security']).toContain('max-age=');
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['referrer-policy']).toBe('same-origin');
  expect(h['content-security-policy']).toContain("default-src 'self'");
  for (const p of ['/sw.js', '/manifest.webmanifest']) {
    const res = await request.get(p);
    expect(res.status(), p).toBe(200);
    expect(res.headers()['cache-control'], p).toBe('no-cache');
  }
  await page.goto('/me');
  const asset = await page.evaluate(() => [...document.scripts].map((s) => s.src).find((s) => s.includes('/assets/')));
  const res = await request.get(new URL(asset).pathname);
  expect(res.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
  expect(res.headers()['content-type']).toContain('javascript');
});

test('the app runs under the Content Security Policy: no violations on the main screens, the service worker installs', async ({ page }) => {
  const violations = [];
  await page.exposeFunction('reportViolation', (v) => violations.push(v));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => window.reportViolation(`${e.violatedDirective} ${e.blockedURI}`)));
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) errors.push(m.text()); });
  await session(page);
  await mockApi(page);
  await openBhw(page, '/me');
  await page.evaluate(() => window.__bhc.setup('123456'));
  await page.goto('/households');
  await page.goto('/masterlists');
  await page.goto('/print/household/blank');
  await expect(page.locator('[data-print-form]')).toBeVisible();
  await page.goto('/me');
  await passGate(page);
  await page.getByRole('button', { name: 'Change password' }).click(); // opens a dialog, which uses inline style attributes
  await expect(page.getByRole('dialog')).toBeVisible();
  const swReady = await page.evaluate(async () => { const reg = await navigator.serviceWorker.ready; return Boolean(reg.active); });
  expect(swReady).toBe(true);
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});
