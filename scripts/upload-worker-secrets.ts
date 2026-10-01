import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Deploy the one Worker in apps/api/wrangler.toml and set these secrets on it.
 * Secrets omitted from the file are left as they are. This does not create a second Worker.
 */
export function uploadWorkerSecrets(secrets: Record<string, string>): number {
  const rootDir = fileURLToPath(new URL('..', import.meta.url));
  const wranglerJs = resolveWrangler(rootDir);
  const apiDir = join(rootDir, 'apps', 'api');
  const secretsFile = join(tmpdir(), `finance-worker-secrets-${randomUUID()}.json`);
  try {
    writeFileSync(secretsFile, JSON.stringify(secrets), { mode: 0o600 });
    const result = spawnSync(
      process.execPath,
      [wranglerJs, 'deploy', '--secrets-file', secretsFile],
      { cwd: apiDir, stdio: 'inherit' },
    );
    return result.status ?? 1;
  } finally {
    rmSync(secretsFile, { force: true });
  }
}

/** Wrangler is hoisted to the repo root when the API workspace does not nest it. */
function resolveWrangler(rootDir: string): string {
  const candidates = [
    join(rootDir, 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    join(rootDir, 'apps', 'api', 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
  ];
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error('wrangler is not installed. Run npm install.');
  return found;
}
