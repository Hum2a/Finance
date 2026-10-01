import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { uploadWorkerSecrets } from './upload-worker-secrets';
import { generateBetterAuthSecret, mergeDevVars } from './worker-secrets';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const envPath = join(rootDir, '.env');
const envExamplePath = join(rootDir, '.env.example');
const devVarsPath = join(rootDir, 'apps', 'api', '.dev.vars');
const devVarsExamplePath = join(rootDir, 'apps', 'api', '.dev.vars.example');

const secret = generateBetterAuthSecret();
const update = { BETTER_AUTH_SECRET: secret };

function writeKey(path: string, examplePath: string): void {
  const existing = existsSync(path)
    ? readFileSync(path, 'utf8')
    : existsSync(examplePath)
      ? readFileSync(examplePath, 'utf8')
      : '';
  writeFileSync(path, mergeDevVars(existing, update));
}

writeKey(envPath, envExamplePath);
writeKey(devVarsPath, devVarsExamplePath);
console.log('Wrote BETTER_AUTH_SECRET to .env and apps/api/.dev.vars.');

const status = uploadWorkerSecrets(update);
if (status !== 0) {
  console.error(
    'The Worker upload failed. .env already has the new secret. Run npm run secrets:sync to upload it without generating another one.',
  );
  process.exit(status);
}

console.log('Rotated BETTER_AUTH_SECRET on the Worker. Existing sessions are signed out.');
