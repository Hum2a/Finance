ALTER TABLE "accounts" ADD COLUMN "rolled_into_account_id" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_rolled_into_account_id_accounts_id_fk" FOREIGN KEY ("rolled_into_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Hand-written: the audit action check is not in the Drizzle schema (see 0004_notifications).
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_ck";--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_ck" CHECK (action in ('login', 'otp_requested', 'bulk_update', 'delete', 'restore', 'notification_sent', 'rollover'));
