/**
 * Read-only household/adviser sharing link policy helpers (PRJ-2132).
 */

export type ShareScope = 'net_worth' | 'savings' | 'bills' | 'tax_report' | 'isa';

export interface ShareLinkRecord {
  readonly id: string;
  readonly scopes: readonly ShareScope[];
  readonly expiresAt: string; // ISO-8601 UTC
  readonly revokedAt?: string | null | undefined;
  readonly readOnly: true;
  readonly maxViews?: number | null | undefined;
  readonly viewCount: number;
}

export function evaluateShareLinkAccess(
  link: ShareLinkRecord,
  requestedScope: ShareScope,
  nowIso: string,
): { readonly allowed: boolean; readonly reason: string | null } {
  if (link.revokedAt) return { allowed: false, reason: 'revoked' };
  if (Date.parse(link.expiresAt) <= Date.parse(nowIso)) return { allowed: false, reason: 'expired' };
  if (link.maxViews !== null && link.maxViews !== undefined && link.viewCount >= link.maxViews) {
    return { allowed: false, reason: 'view_limit_reached' };
  }
  if (!link.scopes.includes(requestedScope)) return { allowed: false, reason: 'scope_denied' };
  return { allowed: true, reason: null };
}
