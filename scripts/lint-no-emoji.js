#!/usr/bin/env node
// Fails when any emoji (Unicode Extended_Pictographic) appears in project text files.
// BUILD_PLAN.md 5.11. Usage: node scripts/lint-no-emoji.js [root]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const EMOJI = /\p{Extended_Pictographic}/u;
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'playwright-report', 'test-results', 'backups', 'certs']);
const TEXT_EXT = new Set(['.js', '.jsx', '.mjs', '.cjs', '.md', '.css', '.sql', '.yaml', '.yml', '.html', '.bru', '.py', '.json', '.sh', '.ps1', '.txt', '.svg']);
const SCAN = ['web', 'api', 'packages', 'docs', 'database', 'scripts', 'tests', 'nginx'];

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(path.join(dir, entry.name));
    } else if (TEXT_EXT.has(path.extname(entry.name)) && entry.name !== 'package-lock.json') {
      yield path.join(dir, entry.name);
    }
  }
}

/** Returns [{file, line, char}] for every emoji found under root. */
export function findEmoji(root) {
  const files = [];
  for (const d of SCAN) if (fs.existsSync(path.join(root, d))) files.push(...walk(path.join(root, d)));
  for (const f of fs.readdirSync(root)) if (f.endsWith('.md')) files.push(path.join(root, f));
  const hits = [];
  for (const file of files) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((text, i) => {
      const m = EMOJI.exec(text);
      if (m) hits.push({ file: path.relative(root, file), line: i + 1, char: m[0] });
    });
  }
  return hits;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const hits = findEmoji(root);
  for (const h of hits) console.error(`${h.file}:${h.line} emoji U+${h.char.codePointAt(0).toString(16).toUpperCase()}`);
  if (hits.length) { console.error(`${hits.length} emoji found. No emojis anywhere (BUILD_PLAN.md 5.11).`); process.exit(1); }
  console.log('No emojis found.');
}
