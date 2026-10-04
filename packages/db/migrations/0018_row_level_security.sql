-- Hand-written. Drizzle does not model the NOLOGIN role, FORCE ROW LEVEL SECURITY,
-- or the auth-table exceptions. An unset app.user_id matches no financial row.
-- The Worker sets the role and the settings on one pinned connection per request.
-- The Neon SQL editor, connected as the table owner, also sees no financial rows
-- until: select set_config('app.user_id', '<id>', false);

CREATE ROLE finance_app NOLOGIN NOBYPASSRLS;--> statement-breakpoint
GRANT finance_app TO CURRENT_USER;--> statement-breakpoint

GRANT USAGE ON SCHEMA public TO finance_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO finance_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO finance_app;--> statement-breakpoint

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'providers', 'accounts', 'balance_snapshots', 'rate_history', 'contributions',
    'goals', 'goal_accounts', 'forecast_settings', 'reference_rates',
    'user_settings', 'notification_log',
    'categories', 'category_rules', 'imports', 'transactions', 'budgets', 'import_presets',
    'credit_cards', 'credit_statements', 'credit_entries',
    'clients', 'invoices', 'business_expenses', 'tax_payments'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (user_id = nullif(current_setting(%L, true), %L)) WITH CHECK (user_id = nullif(current_setting(%L, true), %L))',
      t || '_isolation',
      t,
      'app.user_id',
      '',
      'app.user_id',
      ''
    );
  END LOOP;
END $$;--> statement-breakpoint

ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "user" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "session" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "account" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "verification" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "passkey" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "passkey" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_events" FORCE ROW LEVEL SECURITY;--> statement-breakpoint

-- Session and passkey policies do not query "user", so the user policy can
-- look those tables up without recursing. Schedule scope is only for the
-- dormant reminder handler, and it does not unlock financial tables.
CREATE POLICY user_select ON "user" FOR SELECT USING (
  id = nullif(current_setting('app.user_id', true), '')
  OR lower(email) = nullif(current_setting('app.login_email', true), '')
  OR id IN (
    SELECT s.user_id FROM "session" s
    WHERE s.token = nullif(current_setting('app.session_token', true), '')
  )
  OR id IN (
    SELECT p.user_id FROM "passkey" p
    WHERE p.credential_id = nullif(current_setting('app.passkey_credential', true), '')
  )
  OR current_setting('app.auth_scope', true) = 'schedule'
);--> statement-breakpoint
CREATE POLICY user_insert ON "user" FOR INSERT WITH CHECK (
  lower(email) = nullif(current_setting('app.login_email', true), '')
);--> statement-breakpoint
CREATE POLICY user_update ON "user" FOR UPDATE USING (
  id = nullif(current_setting('app.user_id', true), '')
  OR lower(email) = nullif(current_setting('app.login_email', true), '')
) WITH CHECK (
  id = nullif(current_setting('app.user_id', true), '')
  OR lower(email) = nullif(current_setting('app.login_email', true), '')
);--> statement-breakpoint
CREATE POLICY user_delete ON "user" FOR DELETE USING (
  id = nullif(current_setting('app.user_id', true), '')
);--> statement-breakpoint

CREATE POLICY session_isolation ON "session" FOR ALL USING (
  token = nullif(current_setting('app.session_token', true), '')
  OR user_id = nullif(current_setting('app.user_id', true), '')
) WITH CHECK (
  token = nullif(current_setting('app.session_token', true), '')
  OR user_id = nullif(current_setting('app.user_id', true), '')
);--> statement-breakpoint

CREATE POLICY auth_account_isolation ON "account" FOR ALL USING (
  user_id = nullif(current_setting('app.user_id', true), '')
  OR user_id IN (
    SELECT id FROM "user"
    WHERE lower(email) = nullif(current_setting('app.login_email', true), '')
  )
  OR user_id IN (
    SELECT p.user_id FROM "passkey" p
    WHERE p.credential_id = nullif(current_setting('app.passkey_credential', true), '')
  )
) WITH CHECK (
  user_id = nullif(current_setting('app.user_id', true), '')
  OR user_id IN (
    SELECT id FROM "user"
    WHERE lower(email) = nullif(current_setting('app.login_email', true), '')
  )
  OR user_id IN (
    SELECT p.user_id FROM "passkey" p
    WHERE p.credential_id = nullif(current_setting('app.passkey_credential', true), '')
  )
);--> statement-breakpoint

CREATE POLICY passkey_isolation ON "passkey" FOR ALL USING (
  user_id = nullif(current_setting('app.user_id', true), '')
  OR credential_id = nullif(current_setting('app.passkey_credential', true), '')
) WITH CHECK (
  user_id = nullif(current_setting('app.user_id', true), '')
  OR credential_id = nullif(current_setting('app.passkey_credential', true), '')
);--> statement-breakpoint

-- Login may write the OTP row (sign-in-otp-email) and the magic-link row.
-- Passkey ceremonies set app.auth_scope and may read the challenge they stored.
CREATE POLICY verification_isolation ON "verification" FOR ALL USING (
  identifier = nullif(current_setting('app.verification_identifier', true), '')
  OR (
    nullif(current_setting('app.login_email', true), '') IS NOT NULL
    AND (
      identifier = 'sign-in-otp-' || nullif(current_setting('app.login_email', true), '')
      OR identifier LIKE 'magic-link:%'
    )
  )
  OR current_setting('app.auth_scope', true) = 'passkey'
) WITH CHECK (
  identifier = nullif(current_setting('app.verification_identifier', true), '')
  OR (
    nullif(current_setting('app.login_email', true), '') IS NOT NULL
    AND (
      identifier = 'sign-in-otp-' || nullif(current_setting('app.login_email', true), '')
      OR identifier LIKE 'magic-link:%'
    )
  )
  OR current_setting('app.auth_scope', true) = 'passkey'
);--> statement-breakpoint

CREATE POLICY audit_select ON "audit_events" FOR SELECT USING (
  user_id = nullif(current_setting('app.user_id', true), '')
);--> statement-breakpoint
CREATE POLICY audit_insert ON "audit_events" FOR INSERT WITH CHECK (
  user_id = nullif(current_setting('app.user_id', true), '')
  OR (
    current_setting('app.audit_pre_user', true) = '1'
    AND (
      user_id IS NULL
      OR user_id IN (
        SELECT id FROM "user"
        WHERE lower(email) = nullif(current_setting('app.login_email', true), '')
      )
    )
  )
);--> statement-breakpoint
CREATE POLICY audit_update ON "audit_events" FOR UPDATE USING (
  user_id = nullif(current_setting('app.user_id', true), '')
) WITH CHECK (
  user_id = nullif(current_setting('app.user_id', true), '')
);--> statement-breakpoint
CREATE POLICY audit_delete ON "audit_events" FOR DELETE USING (
  user_id = nullif(current_setting('app.user_id', true), '')
);
