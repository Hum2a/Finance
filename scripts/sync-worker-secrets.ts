import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { uploadWorkerSecrets } from './upload-worker-secrets';
import { mergeDevVars, parseDotenv, resolveWorkerSecrets } from './worker-secrets';

const rootDir = fileURLToPath(new URL('..', import.meta.url));
const envPath = join(rootDir, '.env');
const devVarsPath = join(rootDir, 'apps', 'api', '.dev.vars');
const devVarsExamplePath = join(rootDir, 'apps', 'api', '.dev.vars.example');

function pullNeonEnv(): void {
  if (process.env.NEON_SKIP_PULL === '1') return;
  if (!existsSync(join(rootDir, '.neon'))) return;
  const result = spawnSync('neon', ['env', 'pull'], {
    cwd: rootDir,
    stdio: 'inherit',
    shell: true,
  });
  if (result.status !== 0) {
    console.error('neon env pull failed. Continuing with the existing .env and process environment.');
  }
}

pullNeonEnv();

const fileEnv = existsSync(envPath) ? parseDotenv(readFileSync(envPath, 'utf8')) : {};
const { secrets, missing } = resolveWorkerSecrets(fileEnv, process.env);
const names = Object.keys(secrets);

if (names.length === 0) {
  console.error(`Missing worker secrets: ${missing.join(', ')}`);
  process.exit(1);
}

const existingDevVars = existsSync(devVarsPath)
  ? readFileSync(devVarsPath, 'utf8')
  : existsSync(devVarsExamplePath)
    ? readFileSync(devVarsExamplePath, 'utf8')
    : '';
writeFileSync(devVarsPath, mergeDevVars(existingDevVars, secrets));
console.log(`Updated apps/api/.dev.vars: ${names.join(', ')}`);

const status = uploadWorkerSecrets(secrets);
if (status !== 0) process.exit(status);

console.log(`Synced worker secrets: ${names.join(', ')}`);
if (missing.length > 0) {
  console.error(`Missing worker secrets: ${missing.join(', ')}`);
  process.exit(1);
}
