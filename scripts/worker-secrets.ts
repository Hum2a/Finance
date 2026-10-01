import { randomBytes } from 'node:crypto';

/** Worker secrets uploaded by `npm run secrets:sync`. Names only; values stay out of git. */
export const WORKER_SECRET_NAMES = ['DATABASE_URL', 'RESEND_API_KEY', 'BETTER_AUTH_SECRET'] as const;

export type WorkerSecretName = (typeof WORKER_SECRET_NAMES)[number];

export function parseDotenv(text: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const key = match[1];
    if (!key) continue;
    let value = match[2] ?? '';
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export function selectWorkerSecrets(env: Record<string, string>): {
  secrets: Partial<Record<WorkerSecretName, string>>;
  missing: WorkerSecretName[];
} {
  const secrets: Partial<Record<WorkerSecretName, string>> = {};
  const missing: WorkerSecretName[] = [];
  for (const name of WORKER_SECRET_NAMES) {
    const value = env[name];
    if (!value) {
      missing.push(name);
      continue;
    }
    secrets[name] = value;
  }
  return { secrets, missing };
}

export function resolveWorkerSecrets(
  fileEnv: Record<string, string>,
  processEnv: Record<string, string | undefined>,
): ReturnType<typeof selectWorkerSecrets> {
  const merged: Record<string, string> = { ...fileEnv };
  for (const name of WORKER_SECRET_NAMES) {
    const fromProcess = processEnv[name];
    if (fromProcess) merged[name] = fromProcess;
  }
  return selectWorkerSecrets(merged);
}

/** Replace or append secret lines. Leaves comments and other keys, including OTP_TEST_HOOK, alone. */
export function mergeDevVars(existing: string, updates: Record<string, string>): string {
  for (const value of Object.values(updates)) {
    if (value.includes('\n') || value.includes('\r')) {
      throw new Error('A worker secret contains a newline');
    }
  }
  const pending = new Set(Object.keys(updates));
  const next = existing.split(/\r?\n/).map((line) => {
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line.trim());
    const key = match?.[1];
    if (!key || !pending.has(key)) return line;
    pending.delete(key);
    return `${key}=${formatDotenvValue(updates[key] ?? '')}`;
  });
  if (next.length > 0 && next[next.length - 1] === '') next.pop();
  for (const key of pending) next.push(`${key}=${formatDotenvValue(updates[key] ?? '')}`);
  return `${next.join('\n')}\n`;
}

/** 32 bytes, base64url. Long enough for Better Auth (minimum 32 characters). */
export function generateBetterAuthSecret(): string {
  return randomBytes(32).toString('base64url');
}

function formatDotenvValue(value: string): string {
  if (/[\s#"']/.test(value)) return `"${value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
  return value;
}
