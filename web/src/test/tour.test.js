import { test } from 'vitest';
import assert from 'node:assert/strict';
import { tourStepsFor, TOUR_STEPS } from '@bhc/shared';
import { shouldAutoStart, nextStep, prevStep, findTourTarget } from '../lib/tour.js';

test('the tour starts only when neither the server nor the phone says it was seen', () => {
  const user = { id: 2, role: 'BHW', tour_seen_at: null };
  assert.equal(shouldAutoStart({ user, localSeen: false }), true);
  assert.equal(shouldAutoStart({ user, localSeen: true }), false);
  assert.equal(shouldAutoStart({ user: { ...user, tour_seen_at: '2026-11-30T00:00:00.000Z' }, localSeen: false }), false);
  assert.equal(shouldAutoStart({ user: null, localSeen: false }), false);
});

test('steps move forward in order, end with null, and back stops at the first', () => {
  const total = tourStepsFor('BHW').length;
  assert.equal(total, 6);
  const order = [];
  for (let i = 0; i !== null; i = nextStep(i, total)) order.push(i);
  assert.deepEqual(order, [0, 1, 2, 3, 4, 5]);
  assert.equal(prevStep(0), 0);
  assert.equal(prevStep(3), 2);
});

test('BHW and Admin get different steps, and an unknown role gets none', () => {
  assert.equal(tourStepsFor('ADMIN').length, 4);
  assert.notDeepEqual(TOUR_STEPS.BHW.map((s) => s.title), TOUR_STEPS.ADMIN.map((s) => s.title));
  assert.deepEqual(tourStepsFor('NOBODY'), []);
});

test('findTourTarget skips a hidden duplicate and returns the visible one', () => {
  const mk = (visible) => ({ getClientRects: () => (visible ? [{}] : []) });
  const hidden = mk(false);
  const shown = mk(true);
  const root = { querySelectorAll: () => [hidden, shown] };
  globalThis.CSS ??= { escape: (s) => s };
  assert.equal(findTourTarget(root, '/households'), shown);
  assert.equal(findTourTarget({ querySelectorAll: () => [hidden] }, '/households'), null);
  assert.equal(findTourTarget(root, ''), null);
});
