CREATE TABLE "income_receipts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"received_on" date NOT NULL,
	"amount_pence" integer NOT NULL,
	"kind" text NOT NULL,
	"payer" text NOT NULL,
	"description" text,
	"transaction_id" text,
	"taxable" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "income_receipts_amount_ck" CHECK ("income_receipts"."amount_pence" > 0),
	CONSTRAINT "income_receipts_kind_ck" CHECK ("income_receipts"."kind" IN ('payroll','invoice','reimbursement','transfer_repayment','interest','other'))
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "funding_account_id" text;--> statement-breakpoint
ALTER TABLE "income_receipts" ADD CONSTRAINT "income_receipts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "income_receipts_user_day_idx" ON "income_receipts" USING btree ("user_id","received_on");--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_funding_account_id_accounts_id_fk" FOREIGN KEY ("funding_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "income_receipts" TO finance_app;--> statement-breakpoint
ALTER TABLE "income_receipts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "income_receipts" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS income_receipts_isolation ON "income_receipts";--> statement-breakpoint
CREATE POLICY income_receipts_isolation ON "income_receipts" FOR ALL USING (user_id = nullif(current_setting('app.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), ''));