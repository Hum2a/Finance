ALTER TABLE "transactions" DROP CONSTRAINT "transactions_source_ck";--> statement-breakpoint
ALTER TABLE "balance_snapshots" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD COLUMN "external_ref" text;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "pending" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_entries_user_ref_uidx" ON "credit_entries" USING btree ("user_id","external_ref") WHERE "credit_entries"."external_ref" is not null;--> statement-breakpoint
ALTER TABLE "balance_snapshots" ADD CONSTRAINT "balance_snapshots_source_ck" CHECK (source in ('manual','emma','api'));--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_source_ck" CHECK (source in ('emma_csv', 'monzo_csv', 'manual', 'emma'));