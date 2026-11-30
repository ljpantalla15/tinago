import { test } from 'vitest';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findEmoji } from '../../../scripts/lint-no-emoji.js';

test('lint-no-emoji finds an emoji and ignores plain text', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'emoji-'));
  fs.mkdirSync(path.join(root, 'docs'));
  fs.writeFileSync(path.join(root, 'docs', 'ok.md'), 'Plain words, no emoji. Copyright (c) 2026.\n');
  assert.deepEqual(findEmoji(root), []);
  fs.writeFileSync(path.join(root, 'docs', 'bad.md'), 'line one\nthumbs \u{1F44D} up\n');
  const hits = findEmoji(root);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].line, 2);
});
