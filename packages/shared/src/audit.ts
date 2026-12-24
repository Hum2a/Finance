import { z } from 'zod';

export const AUDIT_ACTIONS = ['login', 'otp_requested', 'bulk_update', 'delete', 'restore', 'notification_sent', 'rollover', 'passkey_added', 'passkey_removed', 'api_token_created', 'api_token_updated', 'api_token_revoked', 'api_token_revealed', 'api_token_rotated'] as const;

export const auditActionSchema = z.enum(AUDIT_ACTIONS);

export const auditEventSchema = z.object({
  id: z.string(),
  userId: z.string().nullable(),
  action: auditActionSchema,
  entity: z.string().nullable(),
  entityId: z.string().nullable(),
  detail: z.record(z.string(), z.unknown()).nullable(),
  ip: z.string().nullable(),
  createdAt: z.string().datetime(),
});

export type AuditEvent = z.infer<typeof auditEventSchema>;

export const auditListSchema = z.object({
  events: z.array(auditEventSchema),
  total: z.number().int().nonnegative().optional(),
  limit: z.number().int().positive().optional(),
  offset: z.number().int().nonnegative().optional(),
  hasMore: z.boolean().optional(),
});

export type AuditList = z.infer<typeof auditListSchema>;
