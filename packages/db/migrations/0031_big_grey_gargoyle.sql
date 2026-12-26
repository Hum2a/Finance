ALTER TABLE "accounts" ADD COLUMN "sync_source" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "last_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "connection_status" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "connection_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD COLUMN "direct_debit_account_id" text;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD COLUMN "expected_monthly_repayment_pence" integer;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD COLUMN "external_account_id" text;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD COLUMN "sync_source" text;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD COLUMN "last_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD COLUMN "connection_status" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD COLUMN "connection_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD CONSTRAINT "credit_cards_direct_debit_account_id_accounts_id_fk" FOREIGN KEY ("direct_debit_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_sync_source_ck" CHECK (sync_source is null or sync_source in ('emma', 'enable_banking', 'manual', 'api'));--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_connection_status_ck" CHECK (connection_status in ('working', 'bank_down', 'needs_renewal', 'manual'));--> statement-breakpoint
ALTER TABLE "credit_cards" ADD CONSTRAINT "credit_cards_expected_repayment_ck" CHECK (expected_monthly_repayment_pence is null or expected_monthly_repayment_pence >= 0);--> statement-breakpoint
ALTER TABLE "credit_cards" ADD CONSTRAINT "credit_cards_sync_source_ck" CHECK (sync_source is null or sync_source in ('emma', 'enable_banking', 'manual', 'api'));--> statement-breakpoint
ALTER TABLE "credit_cards" ADD CONSTRAINT "credit_cards_connection_status_ck" CHECK (connection_status in ('working', 'bank_down', 'needs_renewal', 'manual'));