CREATE TABLE "api_tokens" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"token_ciphertext" text NOT NULL,
	"token_prefix" text NOT NULL,
	"permissions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "api_tokens_token_hash_unique" ON "api_tokens" USING btree ("token_hash");--> statement-breakpoint
-- Hand-written RLS: owner sees own tokens; a presented token hash unlocks
-- only that one row (for authentication before the user is known).
ALTER TABLE "api_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "api_tokens" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY api_tokens_isolation ON "api_tokens" FOR ALL USING (
  user_id = nullif(current_setting('app.user_id', true), '')
  OR token_hash = nullif(current_setting('app.api_token_hash', true), '')
) WITH CHECK (
  user_id = nullif(current_setting('app.user_id', true), '')
  OR token_hash = nullif(current_setting('app.api_token_hash', true), '')
);--> statement-breakpoint
DROP POLICY user_select ON "user";--> statement-breakpoint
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
  OR id IN (
    SELECT t.user_id FROM "api_tokens" t
    WHERE t.token_hash = nullif(current_setting('app.api_token_hash', true), '')
  )
  OR current_setting('app.auth_scope', true) = 'schedule'
);
--> statement-breakpoint
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_ck";--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_ck" CHECK (action in ('login', 'otp_requested', 'bulk_update', 'delete', 'restore', 'notification_sent', 'rollover', 'passkey_added', 'passkey_removed', 'api_token_created', 'api_token_updated', 'api_token_revoked', 'api_token_revealed', 'api_token_rotated'));
