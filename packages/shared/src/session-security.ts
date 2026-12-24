/**
 * Pure helpers for 90-day session/device lists, revoke-all planning, and new-login alerts (PRJ-2066).
 */

export interface DeviceSession {
  readonly id: string;
  readonly userId: string;
  readonly deviceFingerprint: string;
  readonly userAgentSummary: string;
  readonly ipHash: string;
  readonly createdAt: string; // ISO-8601 UTC
  readonly lastSeenAt: string; // ISO-8601 UTC
  readonly expiresAt: string; // ISO-8601 UTC
  readonly revokedAt?: string | null | undefined;
}

export interface SessionView {
  readonly id: string;
  readonly deviceSummary: string;
  readonly active: boolean;
  readonly isCurrent: boolean;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  readonly expiresAt: string;
  readonly daysRemaining: number;
}

const DAY_MS = 86_400_000;

export function summariseSessions(
  sessions: readonly DeviceSession[],
  currentSessionId: string,
  nowIso: string,
): SessionView[] {
  const now = Date.parse(nowIso);
  return [...sessions]
    .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt))
    .map((s) => {
      const expiresMs = Date.parse(s.expiresAt);
      const revoked = Boolean(s.revokedAt);
      const expired = expiresMs <= now;
      const daysRemaining = revoked || expired ? 0 : Math.ceil((expiresMs - now) / DAY_MS);
      return {
        id: s.id,
        deviceSummary: s.userAgentSummary || 'Unknown device',
        active: !revoked && !expired,
        isCurrent: s.id === currentSessionId,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
        daysRemaining,
      };
    });
}

export function planRevokeOtherSessions(
  sessions: readonly DeviceSession[],
  currentSessionId: string,
  nowIso: string,
): string[] {
  const now = Date.parse(nowIso);
  return sessions
    .filter((s) => s.id !== currentSessionId && !s.revokedAt && Date.parse(s.expiresAt) > now)
    .map((s) => s.id);
}

export interface NewLoginAlert {
  readonly shouldAlert: boolean;
  readonly reason: 'new_device' | 'new_ip_hash' | null;
  readonly deviceSummary: string;
}

export function evaluateNewLoginAlert(
  incoming: Pick<DeviceSession, 'deviceFingerprint' | 'ipHash' | 'userAgentSummary'>,
  priorSessions: readonly DeviceSession[],
): NewLoginAlert {
  if (priorSessions.length === 0) {
    return { shouldAlert: false, reason: null, deviceSummary: incoming.userAgentSummary || 'Unknown device' };
  }
  const seenDevice = priorSessions.some((s) => s.deviceFingerprint === incoming.deviceFingerprint);
  if (!seenDevice) {
    return {
      shouldAlert: true,
      reason: 'new_device',
      deviceSummary: incoming.userAgentSummary || 'Unknown device',
    };
  }
  const seenIp = priorSessions.some((s) => s.ipHash === incoming.ipHash);
  if (!seenIp) {
    return {
      shouldAlert: true,
      reason: 'new_ip_hash',
      deviceSummary: incoming.userAgentSummary || 'Unknown device',
    };
  }
  return { shouldAlert: false, reason: null, deviceSummary: incoming.userAgentSummary || 'Unknown device' };
}
