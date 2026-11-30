import { test, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sourceToRegExp, headersFor, matchRewrite } from '../../scripts/vercel-mirror.mjs';

// web/vercel.json (BUILD_PLAN.md 11.12): same-origin API rewrite, SPA fallback, cache and security headers.
const config = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));

test('/api/* is rewritten to the API project with the path and query kept, before the SPA fallback', () => {
  expect(config.rewrites[0]).toEqual({ source: '/api/:path*', destination: 'https://bhc-api.vercel.app/api/:path*' });
  expect(matchRewrite('/api/auth/login')).toBe('https://bhc-api.vercel.app/api/auth/login');
  expect(matchRewrite('/api/sync/pull')).toBe('https://bhc-api.vercel.app/api/sync/pull');
  expect(matchRewrite('/api/health')).toBe('https://bhc-api.vercel.app/api/health');
});

test('app routes fall back to index.html, but missing files and assets do not', () => {
  for (const p of ['/', '/me', '/households/123', '/round/abc', '/print/household/blank', '/print/round/1/zone/2']) expect(matchRewrite(p), p).toBe('/index.html');
  for (const p of ['/assets/index-abc.js', '/icons/pwa-192.png', '/robots.txt', '/sw.js', '/missing.map']) expect(matchRewrite(p), p).toBeNull();
});

test('every page gets the security headers, and the CSP allows only this origin', () => {
  const h = headersFor('/households/1');
  expect(h['Strict-Transport-Security']).toMatch(/max-age=\d{8,}/);
  expect(h['X-Content-Type-Options']).toBe('nosniff');
  expect(h['Referrer-Policy']).toBe('same-origin');
  expect(h['X-Frame-Options']).toBe('DENY');
  const csp = h['Content-Security-Policy'];
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toMatch(/script-src[^;]*('unsafe-inline'|'unsafe-eval'|https?:)/);
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).not.toMatch(/https?:\/\//); // nothing outside this origin
});

test('the service worker and manifest are never cached, and hashed assets are cached for a year', () => {
  for (const p of ['/sw.js', '/registerSW.js', '/manifest.webmanifest']) expect(headersFor(p)['Cache-Control'], p).toBe('no-cache');
  expect(headersFor('/assets/index-abc.js')['Cache-Control']).toBe('public, max-age=31536000, immutable');
  expect(headersFor('/me')['Cache-Control']).toBeUndefined();
  expect(headersFor('/assets/index-abc.js')['X-Content-Type-Options']).toBe('nosniff'); // page-wide headers still apply
});

test('vercel.json holds no secrets', () => {
  expect(JSON.stringify(config)).not.toMatch(/DATABASE_URL|JWT_SECRET|password|token|postgres:\/\//i);
});

test('the source matcher handles :name*, literals, and regex groups', () => {
  expect(sourceToRegExp('/api/:path*').test('/api/a/b')).toBe(true);
  expect(sourceToRegExp('/sw.js').test('/swxjs')).toBe(false);
  expect(sourceToRegExp('/(sw.js|registerSW.js)').test('/registerSW.js')).toBe(true);
});
