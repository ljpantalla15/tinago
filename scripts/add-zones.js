#!/usr/bin/env node
// Creates the puroks on a new production database (BUILD_PLAN.md 13.1). Production has none, because the only zone rows were in the demo seed.
// The app lists puroks 1 to 5 by id (web/src/constants.js), so they must be created in order on an empty table: Purok 1 gets id 1, and so on.
//
// Usage:  node scripts/add-zones.js "Purok 1" "Purok 2" "Purok 3" "Purok 4" "Purok 5"
//         Optional description after an equals sign: "Purok 1=Near the river"
// Connection: MIGRATE_DATABASE_URL (the owner role), or DATABASE_URL, from the environment or .env. The URL is never printed.
// It refuses when zones already exist, so running it twice changes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

/** "Purok 1=Near the river" -> { name, description }. */
export function parseZoneArg(arg) {
  const [name, ...rest] = String(arg).split('=');
  return { name: name.trim(), description: rest.join('=').trim() || null };
}

/** Inserts the zones in order inside one transaction. Throws when any zone exists or a name repeats or is blank. */
export async function addZones(client, args) {
  const zones = args.map(parseZoneArg);
  if (!zones.length) throw new Error('Give at least one purok name, for example: "Purok 1".');
  if (zones.some((z) => !z.name)) throw new Error('A purok name cannot be blank.');
  const keys = zones.map((z) => z.name.toLowerCase());
  if (new Set(keys).size !== keys.length) throw new Error('Two puroks have the same name.');
  try {
    await client.query('BEGIN');
    const existing = (await client.query('SELECT count(*)::int AS n FROM zones')).rows[0].n;
    if (existing > 0) throw new Error(`The database already has ${existing} purok(s). Nothing was added.`);
    const out = [];
    for (const z of zones) {
      out.push((await client.query('INSERT INTO zones (zone_name, description) VALUES ($1, $2) RETURNING id, zone_name', [z.name, z.description])).rows[0]);
    }
    await client.query('COMMIT');
    return out.map((r) => ({ id: Number(r.id), name: r.zone_name }));
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

async function main() {
  const envFile = path.resolve(here, '../.env');
  if (fs.existsSync(envFile)) { try { process.loadEnvFile(envFile); } catch { /* keep the shell environment */ } }
  const url = process.env.MIGRATE_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('Set MIGRATE_DATABASE_URL (the owner role) or DATABASE_URL.');
  const target = new URL(url);
  target.hostname = target.hostname.replace('-pooler', ''); // one short transaction, but the direct host is the safe one for changes
  const pg = createRequire(path.resolve(here, '../api/package.json'))('pg');
  const client = new pg.Client({ connectionString: target.toString(), connectionTimeoutMillis: 15000 });
  await client.connect();
  try {
    const made = await addZones(client, process.argv.slice(2));
    for (const z of made) console.log(`Created ${z.name} with id ${z.id}.`);
  } finally { await client.end(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => { console.error(`Not created: ${err.message}`); process.exit(1); });
}
