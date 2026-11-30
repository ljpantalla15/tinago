import test from 'node:test';
import assert from 'node:assert/strict';
import { HELP_TOPICS, helpTopicsFor } from '../src/index.js';

test('every topic has 3 to 6 steps, a title, and valid roles', () => {
  const ids = new Set();
  for (const t of HELP_TOPICS) {
    assert.ok(!ids.has(t.id), `duplicate id ${t.id}`);
    ids.add(t.id);
    assert.ok(t.title.length > 0);
    assert.ok(t.steps.length >= 3 && t.steps.length <= 6, `${t.id} has ${t.steps.length} steps`);
    assert.ok(t.roles.length > 0 && t.roles.every((r) => r === 'BHW' || r === 'ADMIN'));
    for (const step of t.steps) {
      assert.ok(step.trim().length > 0);
      assert.ok(!step.includes('—'), `${t.id} uses an em dash`);
    }
  }
});

test('both roles get topics and Admin sees its own', () => {
  const bhw = helpTopicsFor('BHW').map((t) => t.id);
  const admin = helpTopicsFor('ADMIN').map((t) => t.id);
  assert.ok(bhw.includes('add-household') && !bhw.includes('manage-users'));
  assert.ok(admin.includes('manage-users') && !admin.includes('add-household'));
  assert.deepEqual(helpTopicsFor('NOBODY'), []);
});
