import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Deploy the one Worker in apps/api/wrangler.toml and set these secrets on it.
 * Secrets omitted from the file are left as they are. This does not create a second Worker.
 */
export function uploadWorkerSecrets(secrets: Record<string, string>): number {
  const rootDir = fileURLToPath(new URL('..', import.meta.url));
  const wranglerJs = join(rootDir, 'apps', 'api', 'node_modules', 'wrangler', 'bin', 'wrangler.js');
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
