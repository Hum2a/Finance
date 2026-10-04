import { auditEvents, user, type FinanceAuthDb } from '@finance/db';
import type { AuditEvent } from '@finance/shared';
import { eq } from 'drizzle-orm';
import { auditDetail } from './audit-detail';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';

export type AuditWrite = {
  userId: string | null;
  action: AuditEvent['action'];
  entity?: string;
  entityId?: string;
  detail?: Record<string, unknown>;
  ip?: string;
};

export async function recordAudit(
  db: Pick<PgDatabase<PgQueryResultHKT>, 'insert'>,
  event: AuditWrite
): Promise<void> {
  await db.insert(auditEvents).values({
    id: crypto.randomUUID(),
    userId: event.userId,
    action: event.action,
    entity: event.entity ?? null,
    entityId: event.entityId ?? null,
    detail: auditDetail(event.detail),
    ip: event.ip ?? null,
  });
}

export async function recordOtpRequested(
  db: FinanceAuthDb,
  email: string,
  ip: string
): Promise<void> {
  const [existing] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email));
  await recordAudit(db, {
    userId: existing?.id ?? null,
    action: 'otp_requested',
    entity: 'session',
    detail: { email },
    ip,
  });
}
