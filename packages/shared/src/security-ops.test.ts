import { describe, expect, it } from 'vitest';
import {
  agentTokenPreset,
  detectTokenAnomalies,
  evaluateBackupDrillHealth,
  evaluateNewLoginAlert,
  evaluateTokenRateLimit,
  isAccountAllowedByScope,
  isAllowedWebhookUrl,
  matchingWebhookSubscriptions,
  planBackupRetention,
  planRevokeOtherSessions,
  redactSettingsForScope,
  summariseSessions,
  webhookRetryDelaySeconds,
  webhookSigningPayload,
  type BackupRecord,
  type DeviceSession,
  type TokenUsageSample,
  type WebhookSubscription,
} from './index';

describe('token-governance (PRJ-2059)', () => {
  const now = '2026-12-24T12:00:00.000Z';

  it('enforces minute sliding-window rate limit', () => {
    const samples: TokenUsageSample[] = Array.from({ length: 3 }, (_, i) => ({
      tokenId: 't1',
      endpoint: '/api/accounts',
      method: 'GET',
      statusCode: 200,
      occurredAt: new Date(Date.parse(now) - i * 5_000).toISOString(),
    }));
    const res = evaluateTokenRateLimit(samples, 't1', now, { perMinute: 3, perHour: 100, perDay: 1000 });
    expect(res.allowed).toBe(false);
    expect(res.window).toBe('minute');
    expect(res.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it('detects auth failure spikes, new IP hashes, and sensitive endpoint bursts', () => {
    const samples: TokenUsageSample[] = [
      ...Array.from({ length: 5 }, (_, i) => ({
        tokenId: 't1',
        endpoint: '/api/tokens',
        method: 'GET',
        statusCode: 403,
        ipHash: 'unknown-ip',
        occurredAt: new Date(Date.parse(now) - i * 60_000).toISOString(),
      })),
    ];
    const alerts = detectTokenAnomalies(samples, 't1', now, {
      knownIpHashes: ['known-ip'],
      baselineHourlyCalls: 2,
      thresholds: {
        authFailuresInHour: 5,
        baselineMultiplier: 5,
        minSpikeCalls: 50,
        sensitiveCallsInHour: 5,
      },
    });
    expect(alerts.map((a) => a.code)).toEqual([
      'auth_failure_spike',
      'new_ip_hash',
      'sensitive_endpoint_burst',
    ]);
  });
});

describe('backup-drill (PRJ-2064)', () => {
  const backups: BackupRecord[] = [
    { id: 'b1', createdDate: '2026-12-23', encrypted: true, keyId: 'k1', sizeBytes: 1000, sha256: 'abc', location: 'offsite' },
    { id: 'b2', createdDate: '2026-11-23', encrypted: true, keyId: 'k1', sizeBytes: 980, sha256: 'def', location: 'offsite' },
    { id: 'b3', createdDate: '2026-11-22', encrypted: true, keyId: 'k1', sizeBytes: 970, sha256: 'ghi', location: 'offsite' },
  ];

  it('flags missing or stale drills and unencrypted backups', () => {
    const ok = evaluateBackupDrillHealth(
      backups,
      [{ id: 'd1', backupId: 'b1', drillDate: '2026-12-01', passed: true, rowCountMatch: true, checksumMatch: true, durationSeconds: 42 }],
      '2026-12-24',
    );
    expect(ok.status).toBe('ok');
    expect(ok.issues).toEqual([]);

    const bad = evaluateBackupDrillHealth(
      [{ ...backups[0]!, encrypted: false }],
      [],
      '2026-12-24',
    );
    expect(bad.status).toBe('critical');
    expect(bad.unencryptedCount).toBe(1);
  });

  it('plans daily and monthly retention without deleting newest copy', () => {
    const plan = planBackupRetention(backups, 1, 2);
    expect(plan.keepIds).toEqual(['b1', 'b2']);
    expect(plan.pruneIds).toEqual(['b3']);
  });
});

describe('session-security (PRJ-2066)', () => {
  const now = '2026-12-24T12:00:00.000Z';
  const sessions: DeviceSession[] = [
    {
      id: 's1',
      userId: 'u1',
      deviceFingerprint: 'fp1',
      userAgentSummary: 'Chrome / Windows',
      ipHash: 'ip1',
      createdAt: '2026-12-01T10:00:00.000Z',
      lastSeenAt: '2026-12-24T11:55:00.000Z',
      expiresAt: '2027-03-01T10:00:00.000Z',
    },
    {
      id: 's2',
      userId: 'u1',
      deviceFingerprint: 'fp2',
      userAgentSummary: 'Safari / iOS',
      ipHash: 'ip2',
      createdAt: '2026-11-01T10:00:00.000Z',
      lastSeenAt: '2026-12-10T10:00:00.000Z',
      expiresAt: '2027-01-30T10:00:00.000Z',
    },
  ];

  it('summarises active sessions and plans revoke-all excluding current', () => {
    const views = summariseSessions(sessions, 's1', now);
    expect(views[0]?.isCurrent).toBe(true);
    expect(views[0]?.active).toBe(true);
    expect(planRevokeOtherSessions(sessions, 's1', now)).toEqual(['s2']);
  });

  it('alerts on new device or new IP hash when prior sessions exist', () => {
    expect(evaluateNewLoginAlert({ deviceFingerprint: 'fp3', ipHash: 'ip1', userAgentSummary: 'Firefox' }, sessions)).toMatchObject({
      shouldAlert: true,
      reason: 'new_device',
    });
    expect(evaluateNewLoginAlert({ deviceFingerprint: 'fp1', ipHash: 'ip9', userAgentSummary: 'Chrome' }, sessions)).toMatchObject({
      shouldAlert: true,
      reason: 'new_ip_hash',
    });
    expect(evaluateNewLoginAlert({ deviceFingerprint: 'fp1', ipHash: 'ip1', userAgentSummary: 'Chrome' }, sessions).shouldAlert).toBe(false);
  });
});

describe('webhooks (PRJ-2083)', () => {
  it('allows only public https URLs and filters matching enabled subscriptions', () => {
    expect(isAllowedWebhookUrl('https://hooks.example.com/finance')).toBe(true);
    expect(isAllowedWebhookUrl('http://hooks.example.com/finance')).toBe(false);
    expect(isAllowedWebhookUrl('https://localhost/hook')).toBe(false);

    const subs: WebhookSubscription[] = [
      { id: 'w1', url: 'https://a.example.com', enabled: true, events: ['bill.due'], failureCount: 0, maxFailures: 5 },
      { id: 'w2', url: 'https://b.example.com', enabled: true, events: ['bill.due'], failureCount: 5, maxFailures: 5 },
      { id: 'w3', url: 'https://c.example.com', enabled: false, events: ['bill.due'], failureCount: 0, maxFailures: 5 },
    ];
    expect(matchingWebhookSubscriptions(subs, 'bill.due').map((s) => s.id)).toEqual(['w1']);
    expect(webhookRetryDelaySeconds(1)).toBe(30);
    expect(webhookRetryDelaySeconds(10)).toBe(3_600);
    expect(webhookSigningPayload(1234.9, '{"ok":true}')).toBe('1234.{"ok":true}');
  });
});

describe('token-scopes (PRJ-2085)', () => {
  it('enforces account allowlists and redacts DOB by default', () => {
    const preset = agentTokenPreset('assistant_safe');
    expect(preset.allowDobRead).toBe(false);
    expect(isAccountAllowedByScope(preset, 'acc-1')).toBe(true);
    expect(isAccountAllowedByScope({ ...preset, accountAllowlist: ['acc-1'] }, 'acc-2')).toBe(false);
    expect(isAccountAllowedByScope({ ...preset, accountAllowlist: [] }, 'acc-1')).toBe(false);

    const redacted = redactSettingsForScope({ currency: 'GBP', dateOfBirth: '1990-01-01', dob: '1990-01-01', niNumber: 'QQ123456C' }, preset);
    expect(redacted).toEqual({ currency: 'GBP' });
  });
});
