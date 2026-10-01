export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isAllowedEmail(email: string, allowedEmail: string): boolean {
  const allowed = normalizeEmail(allowedEmail);
  if (!allowed) return false;
  return normalizeEmail(email) === allowed;
}
