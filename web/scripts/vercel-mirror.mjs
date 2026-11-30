#!/usr/bin/env node
// A local stand-in for Vercel that reads web/vercel.json and applies it to the built app in dist/ (BUILD_PLAN.md 11.12).
// It is NOT Vercel: it implements only what vercel.json here uses (rewrites with :name* and regex groups, header rules, files first).
// Use it to run the end-to-end tests with the real headers, including the Content Security Policy, before anything is deployed.
//
//   npm run build && node scripts/vercel-mirror.mjs        listens on MIRROR_PORT (default 4180)
//   MIRROR_STUB_API=1   answers the rewritten /api/* itself with a JSON echo, so no API is needed
//   MIRROR_API_ORIGIN=http://127.0.0.1:3000   sends the rewritten /api/* to this origin instead of the one in vercel.json
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dist = path.join(root, 'dist');
const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.map': 'application/json' };

/** vercel.json source -> RegExp. Outside parentheses text is literal and :name* is a named capture. Parentheses are kept as regex. */
export function sourceToRegExp(source) {
  let out = '';
  let depth = 0;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '\\' && depth > 0) { out += ch + (source[i + 1] ?? ''); i += 1; continue; }
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (depth === 0 && ch === ':') {
      const m = /^:(\w+)\*/.exec(source.slice(i));
      if (m) { out += `(?<${m[1]}>.*)`; i += m[0].length - 1; continue; }
    }
    out += depth === 0 && ch !== '(' && ch !== ')' ? ch.replace(/[.*+?^${}|[\]\\]/g, '\\$&') : ch;
  }
  return new RegExp(`^${out}$`);
}

const rewrites = (config.rewrites ?? []).map((r) => ({ ...r, re: sourceToRegExp(r.source) }));
const headerRules = (config.headers ?? []).map((h) => ({ ...h, re: sourceToRegExp(h.source) }));

export function headersFor(pathname) {
  const out = {};
  for (const rule of headerRules) if (rule.re.test(pathname)) for (const { key, value } of rule.headers) out[key] = value;
  return out;
}

export function matchRewrite(pathname) {
  for (const r of rewrites) {
    const m = r.re.exec(pathname);
    if (m) {
      const dest = r.destination.replace(/:(\w+)\*/g, (_, name) => m.groups?.[name] ?? '').replace(/\$(\d)/g, (_, n) => m[Number(n)] ?? '');
      return dest;
    }
  }
  return null;
}

function staticFile(pathname) {
  const clean = path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(dist, clean);
  if (!file.startsWith(dist)) return null;
  return fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://mirror.local');
    const send = (status, body, extra = {}) => { res.writeHead(status, { ...headersFor(url.pathname), ...extra }); res.end(body); };
    try {
      const file = staticFile(url.pathname === '/' ? '/index.html' : url.pathname);
      if (file) return send(200, fs.readFileSync(file), { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });

      const dest = matchRewrite(url.pathname);
      if (!dest) return send(404, 'Not found', { 'Content-Type': 'text/plain' });
      if (/^https?:\/\//.test(dest)) {
        const upstream = new URL(dest);
        if (process.env.MIRROR_STUB_API === '1') {
          return send(200, JSON.stringify({ upstream: upstream.origin, path: upstream.pathname, query: url.search, method: req.method }), { 'Content-Type': 'application/json', 'x-mirror-upstream': upstream.origin });
        }
        const origin = process.env.MIRROR_API_ORIGIN ?? upstream.origin;
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const r = await fetch(origin + upstream.pathname + url.search, { method: req.method, headers: { 'content-type': req.headers['content-type'] ?? 'application/json', ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}) }, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
        return send(r.status, Buffer.from(await r.arrayBuffer()), { 'Content-Type': r.headers.get('content-type') ?? 'application/json' });
      }
      const target = staticFile(dest);
      if (!target) return send(404, 'Not found', { 'Content-Type': 'text/plain' });
      return send(200, fs.readFileSync(target), { 'Content-Type': TYPES[path.extname(target)] ?? 'application/octet-stream' });
    } catch (err) {
      return send(502, `Mirror error: ${err.message}`, { 'Content-Type': 'text/plain' });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.MIRROR_PORT || 4180);
  createServer().listen(port, '127.0.0.1', () => console.log(`Vercel mirror on http://127.0.0.1:${port} (dist/ + vercel.json)`));
}
