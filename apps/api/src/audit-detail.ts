const SECRET_KEYS = new Set(['otp', 'code', 'url', 'token', 'secret', 'password']);

export function auditDetail(detail: Record<string, unknown> | undefined): string | null {
  if (!detail) return null;
  for (const key of Object.keys(detail)) {
    if (SECRET_KEYS.has(key.toLowerCase())) {
      throw new Error('Audit detail contains a secret');
    }
  }
  return JSON.stringify(detail);
}
