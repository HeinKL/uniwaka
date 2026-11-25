#!/usr/bin/env node
/**
 * Sets a new password for a Uniwaka account, for when it's been forgotten.
 *
 *   npm run set-password                    # asks for the email
 *   npm run set-password -- you@example.com
 *
 * The password is typed without showing on screen and goes straight to the database, where
 * it's stored hashed. Needs SUPABASE_DB_URL in .env.local (see run-sql.mjs).
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import pg from 'pg';

const root = resolve(import.meta.dirname, '..');
const envFile = resolve(root, '.env.local');
const env = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
const connectionString = (process.env.SUPABASE_DB_URL ?? env.match(/^SUPABASE_DB_URL=(.+)$/m)?.[1] ?? '')
  .trim()
  .replace(/^["']|["']$/g, '');

function fail(message) {
  console.error(`✖ ${message}`);
  process.exit(1);
}
if (!connectionString) fail('SUPABASE_DB_URL is not set in .env.local.');
if (!process.stdin.isTTY) fail('Run this in a terminal, so the password can be typed in privately.');

/** Asks a question; with `hidden`, what's typed isn't shown. */
function ask(question, hidden = false) {
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        if (s.startsWith(question)) rl.output.write(question);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      done(answer);
    });
  });
}

const email = (process.argv[2] ?? (await ask('Email of the account: '))).trim().toLowerCase();
if (!email) fail('No email given.');

const client = new pg.Client({ connectionString, ssl: { rejectUnauthorized: false } });
try {
  await client.connect();
} catch (e) {
  fail(`Couldn’t connect to the database: ${e.message}`);
}

try {
  const found = await client.query('select id from auth.users where lower(email) = $1', [email]);
  if (found.rowCount === 0) fail(`No account with the email ${email}.`);

  const password = await ask('New password (at least 8 characters, hidden): ', true);
  if (password.length < 8) fail('That’s shorter than 8 characters. Nothing was changed.');
  const again = await ask('Type it again: ', true);
  if (again !== password) fail('The two passwords don’t match. Nothing was changed.');

  // Hashed with bcrypt in the database, the same way Supabase stores passwords
  await client.query(
    `update auth.users
        set encrypted_password = extensions.crypt($2, extensions.gen_salt('bf')),
            email_confirmed_at = coalesce(email_confirmed_at, now()),
            updated_at = now()
      where id = $1`,
    [found.rows[0].id, password],
  );
  console.log(`✔ Password changed for ${email}. Use it in the app and the admin site.`);
} catch (e) {
  fail(e.message);
} finally {
  await client.end();
}
