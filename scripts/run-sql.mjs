#!/usr/bin/env node
/**
 * Runs SQL files against the Supabase database, in order.
 *
 *   npm run seed                 # refresh the demo data (test_rides.sql, then my_trips.sql)
 *   npm run sql -- <file.sql>…   # any other SQL file, e.g. a new migration
 *
 * Needs SUPABASE_DB_URL in .env.local: the "Session pooler" connection string from the Supabase
 * dashboard (Connect), with your database password. It is read here only and never printed.
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import pg from 'pg';

const root = resolve(import.meta.dirname, '..');
const envFile = resolve(root, '.env.local');

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}

const files = process.argv.slice(2);
if (files.length === 0) fail('Give at least one .sql file, e.g. npm run sql -- supabase/seed/test_rides.sql');
for (const f of files) if (!existsSync(resolve(root, f))) fail(`File not found: ${f}`);

const env = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
const match = env.match(/^SUPABASE_DB_URL=(.+)$/m);
const connectionString = (process.env.SUPABASE_DB_URL ?? match?.[1] ?? '')
  .trim()
  .replace(/^["']|["']$/g, '');
if (!connectionString) {
  fail(
    'SUPABASE_DB_URL is not set. Add it to .env.local: Supabase dashboard → Connect → ' +
      'Session pooler, with your database password.',
  );
}
if (connectionString.includes('[YOUR-PASSWORD]')) {
  fail('SUPABASE_DB_URL still contains [YOUR-PASSWORD]. Replace it with your database password.');
}
if (/@db\.[a-z0-9]+\.supabase\.co/.test(connectionString)) {
  console.warn(
    '⚠ SUPABASE_DB_URL uses the direct connection, which only works over IPv6. ' +
      'If this fails, use the Session pooler string instead.',
  );
}

const client = new pg.Client({ connectionString, ssl: { rejectUnauthorized: false } });
try {
  await client.connect();
} catch (e) {
  fail(`Couldn’t connect to the database: ${e.message}`);
}

try {
  for (const f of files) {
    process.stdout.write(`Running ${basename(f)} … `);
    await client.query(readFileSync(resolve(root, f), 'utf8'));
    console.log('done');
  }

  // Quick summary, so you can see the data is fresh
  const { rows } = await client.query(`
    select
      count(*) filter (where kind = 'offer' and depart_at > now()) as rides,
      count(*) filter (where kind = 'request' and depart_at > now() and status = 'open') as requests
    from public.trips`);
  console.log(`✔ Upcoming: ${rows[0].rides} ride offers, ${rows[0].requests} open lift requests`);
} catch (e) {
  console.error(`\n✖ ${e.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}
