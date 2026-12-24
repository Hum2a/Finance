import { sql, type SQL } from 'drizzle-orm';

/** Settings read by the row-level security policies in migration 0018. */
export type RlsContext = {
  userId?: string | null;
  loginEmail?: string | null;
  sessionToken?: string | null;
  verificationIdentifier?: string | null;
  passkeyCredential?: string | null;
  /** Lets the login request record an OTP audit row before a user exists. */
  auditPreUser?: boolean;
  /** `passkey` unlocks that ceremony's verification row. `schedule` lists users only. */
  authScope?: 'passkey' | 'schedule' | null;
  /** SHA-256 hash of a presented API token; unlocks only that token row. */
  apiTokenHash?: string | null;
};

type RlsExecutor = {
  execute: (query: SQL) => Promise<unknown>;
};

export const FINANCE_APP_ROLE = 'finance_app';

/**
 * Replaces every policy setting. Omitted fields are cleared so a reused
 * connection cannot keep the previous request's user.
 */
export async function setRlsContext(db: RlsExecutor, ctx: RlsContext): Promise<void> {
  await db.execute(sql`
    select
      set_config('app.user_id', ${ctx.userId ?? ''}, false),
      set_config('app.login_email', ${ctx.loginEmail ?? ''}, false),
      set_config('app.session_token', ${ctx.sessionToken ?? ''}, false),
      set_config('app.verification_identifier', ${ctx.verificationIdentifier ?? ''}, false),
      set_config('app.passkey_credential', ${ctx.passkeyCredential ?? ''}, false),
      set_config('app.audit_pre_user', ${ctx.auditPreUser ? '1' : ''}, false),
      set_config('app.auth_scope', ${ctx.authScope ?? ''}, false),
      set_config('app.api_token_hash', ${ctx.apiTokenHash ?? ''}, false)
  `);
}

/** Sets the signed-in user without clearing the login email or session token. */
export async function setRlsUser(db: RlsExecutor, userId: string): Promise<void> {
  await db.execute(sql`select set_config('app.user_id', ${userId}, false)`);
}
