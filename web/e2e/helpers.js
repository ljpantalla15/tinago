import { expect } from '@playwright/test';

export const PIN = '123456';
export const BHW = { id: 2, username: 'bhw1', full_name: 'Demo BHW One', role: 'BHW', zone_ids: [1] };
export const ADMIN = { id: 1, username: 'admin1', full_name: 'Demo Administrator', role: 'ADMIN', zone_ids: [] };

/** Signed-in session in the browser. e2e flag turns on window.__bhc (see src/sync/instance.js). */
export async function session(page, user = BHW) {
  await page.addInitScript((u) => {
    sessionStorage.setItem('bhc_token', 't');
    sessionStorage.setItem('bhc_user', JSON.stringify(u));
    localStorage.setItem(`bhc.privacy.ack.${u.id}`, '1');
    localStorage.setItem(`bhc.tour.seen.${u.id}`, '1');
    localStorage.setItem('bhc.e2e', '1');
  }, user);
}

/** Answers every /api call with an empty list unless `handler(url, request)` returns a body. */
export async function mockApi(page, handler = () => undefined) {
  await page.route('**/api/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const custom = handler(url, req);
    let body = custom;
    if (body === undefined) {
      body = { items: [], total: 0 };
      if (url.pathname === '/api/devices') body = { id: req.postDataJSON()?.id };
      else if (url.pathname === '/api/lookups') body = { education_levels: [{ code: 'HG' }] };
      else if (url.pathname === '/api/sync/push') body = { results: (req.postDataJSON()?.ops || []).map((o) => ({ op_id: o.op_id, status: 'applied', row_version: 1, ...(o.entity === 'household' ? { household_no: '202611-BHCT-00042' } : {}) })) };
      else if (url.pathname === '/api/sync/pull') body = { cursor: 1, has_more: false, households: [], residents: [] };
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
}

/** Goes through the PIN screen: sets the PIN the first time on this phone, unlocks after that. */
export async function passGate(page, pin = PIN) {
  const gate = page.locator('[data-local-gate]');
  await gate.waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('#gate-pin').fill(pin);
  if ((await gate.getAttribute('data-local-gate')) === 'setup') await page.locator('#gate-pin2').fill(pin);
  await gate.getByRole('button', { name: /Set PIN|Unlock/ }).click();
  await expect(gate).toHaveCount(0);
}

/** Open a BHW screen and pass the PIN screen. */
export async function openBhw(page, url) {
  await page.goto(url);
  await passGate(page);
}

/** Put rows on the phone (through the test hook) and reload, so screens read them. */
export async function seedLocal(page, { households = [], residents = [] }) {
  await page.evaluate(async ({ households: hh, residents: rs }) => {
    await window.__bhc.store.commitChange({ households: hh, residents: rs });
    await window.__bhc.engine.refresh();
  }, { households, residents });
}
