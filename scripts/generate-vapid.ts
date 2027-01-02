import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateVapidKeys,
  mergeDevVars,
  parseDotenv,
} from './worker-secrets';

/**
 * Generates the Web Push VAPID pair into .env and apps/api/.dev.vars
 * without printing values (PRJ-2090). Run `npm run secrets:sync` after to
 * upload them to the Worker (that also deploys). Refuses to overwrite an
 * existing pair unless --force is passed, because rotating invalidates
 * every browser push subscription.
 */
const rootDir = fileURLToPath(new URL('..', import.meta.url));
const envPath = join(rootDir, '.env');
const envExamplePath = join(rootDir, '.env.example');
const devVarsPath = join(rootDir, 'apps', 'api', '.dev.vars');
const devVarsExamplePath = join(rootDir, 'apps', 'api', '.dev.vars.example');
const force = process.argv.includes('--force');

const existingEnv = existsSync(envPath)
  ? parseDotenv(readFileSync(envPath, 'utf8'))
  : {};
if (
  !force &&
  (existingEnv.VAPID_PUBLIC_KEY || existingEnv.VAPID_PRIVATE_KEY)
) {
  console.error(
    'VAPID keys already exist in .env. Re-run with --force to rotate; ' +
      'rotation invalidates every existing push subscription.'
  );
  process.exit(1);
}

const keys = generateVapidKeys();

function writeKeys(path: string, examplePath: string): void {
  const existing = existsSync(path)
    ? readFileSync(path, 'utf8')
    : existsSync(examplePath)
      ? readFileSync(examplePath, 'utf8')
      : '';
  writeFileSync(path, mergeDevVars(existing, keys), { mode: 0o600 });
}

writeKeys(envPath, envExamplePath);
writeKeys(devVarsPath, devVarsExamplePath);
console.log(
  'Wrote VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to .env and apps/api/.dev.vars (values not printed).'
);
console.log(
  'Next: npm run secrets:sync uploads them to the Worker, then enable push in Settings on each device.'
);
