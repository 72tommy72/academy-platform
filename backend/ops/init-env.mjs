/**
 * Prepares .env for local development, on any OS (Windows included):
 *   npm run env:init
 * Creates .env from .env.example when it doesn't exist, then fills the
 * secrets that are still empty (JWT_ACCESS_SECRET, JWT_REFRESH_SECRET,
 * TWO_FACTOR_ENCRYPTION_KEY) with long random values. Values already set
 * are never changed, so it is safe to run again.
 */
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

const EXAMPLE = '.env.example';
const TARGET = '.env';
const SECRETS = [
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'TWO_FACTOR_ENCRYPTION_KEY',
];

if (!existsSync(TARGET)) {
  copyFileSync(EXAMPLE, TARGET);
  console.log(`Created ${TARGET} from ${EXAMPLE}`);
}

const text = readFileSync(TARGET, 'utf8');
const eol = text.includes('\r\n') ? '\r\n' : '\n';
const filled = [];
const lines = text.split(/\r?\n/).map((line) => {
  const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
  if (!match || !SECRETS.includes(match[1]) || match[2].trim() !== '') {
    return line;
  }
  filled.push(match[1]);
  return `${match[1]}=${randomBytes(48).toString('hex')}`;
});
writeFileSync(TARGET, lines.join(eol));

console.log(
  filled.length
    ? `Generated: ${filled.join(', ')}`
    : 'Secrets were already set: nothing changed',
);
const password = /^DB_PASSWORD=(.*)$/m.exec(lines.join('\n'))?.[1]?.trim();
if (!password || password === 'change_me') {
  console.log(
    'Next: set DB_PASSWORD (and DB_USERNAME / DB_NAME if needed) in .env to your PostgreSQL login, and create the database (e.g. createdb lms).',
  );
}
