import test from 'node:test';
import assert from 'node:assert/strict';
import { passwordProblem, isCommonPassword, MIN_PASSWORD_LENGTH, newPasswordSchema } from '../src/index.js';

test('the minimum is 12 characters', () => {
  assert.equal(MIN_PASSWORD_LENGTH, 12);
  assert.match(passwordProblem('Short#1234'), /at least 12/);
  assert.equal(passwordProblem('Zebra-Quartz-Lantern-91'), null);
  assert.equal(passwordProblem('a1b2c3d4e5f6'), null);
});

test('common passwords are refused as typed and with punctuation or case changed', () => {
  for (const p of ['passwordpassword', 'Password123456', 'Password123!!!!', 'pass-word-12-34-56', 'Iloveyou12345', 'QWERTYUIOP123', 'Tinago-12345']) {
    if (p.length >= 12) assert.match(passwordProblem(p) ?? '', /too common/, p);
  }
  assert.ok(isCommonPassword('PassWord123'));
  assert.ok(!isCommonPassword('Zebra-Quartz-Lantern-91'));
});

test('a password that holds the username or repeats one character is refused', () => {
  assert.match(passwordProblem('xx-maria.santos-xx', { username: 'maria.santos' }), /username/);
  assert.equal(passwordProblem('xx-maria.santos-xx', { username: 'zz' }), null); // too short to matter
  assert.match(passwordProblem('aaaaaaaaaaaa'), /repeat/);
});

test('the zod schema carries the same message', () => {
  assert.equal(newPasswordSchema.safeParse('Zebra-Quartz-Lantern-91').success, true);
  const bad = newPasswordSchema.safeParse('password1234');
  assert.equal(bad.success, false);
  assert.match(bad.error.issues[0].message, /common/);
});
