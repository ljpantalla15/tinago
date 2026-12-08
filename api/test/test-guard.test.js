import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { assertLocalDatabase, isTestRun } from '../src/testGuard.js';

const REMOTE = 'postgres://someone:not-a-real-password@ep-example.ap-southeast-1.aws.neon.tech/bhc';

test('only a database on this computer is accepted', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) assertLocalDatabase(`postgres://u:p@${host}:5432/bhc`);
  for (const url of [REMOTE, 'postgres://u:p@db:5432/bhc', 'postgres://u:p@localhost.example.com/bhc', 'postgres://u:p@localhost/bhc?host=example.com', 'not a url', undefined]) {
    assert.throws(() => assertLocalDatabase(url), /Tests refused/);
  }
});

test('a test run is recognised, and a normal server start is not', () => {
  assert.equal(isTestRun({ NODE_TEST_CONTEXT: 'child' }, ['node']), true);
  assert.equal(isTestRun({}, ['node', '/app/test/auth.test.js']), true);
  assert.equal(isTestRun({}, ['node', '/app/src/server.js']), false);
});

test('loading the API config in a test run with a remote database fails without showing the URL', () => {
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./src/config.js')"], {
    cwd: new URL('..', import.meta.url),
    env: { ...process.env, NODE_TEST_CONTEXT: 'child', DATABASE_URL: REMOTE },
    encoding: 'utf8',
  });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Tests refused/);
  assert.doesNotMatch(run.stderr, /neon\.tech|not-a-real-password/);
});
