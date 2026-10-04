CREATE TABLE "business_expenses" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"spent_on" date NOT NULL,
	"amount_pence" integer NOT NULL,
	"category" text NOT NULL,
	"description" text NOT NULL,
	CONSTRAINT "business_expenses_amount_ck" CHECK ("business_expenses"."amount_pence" > 0),
	CONSTRAINT "business_expenses_category_ck" CHECK ("business_expenses"."category" IN ('office','communications','travel','professional','financial','insurance','premises','marketing','training','staff','other'))
);
--> statement-breakpoint
CREATE TABLE "clients" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"notes" text,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "invoices" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"client_id" text NOT NULL,
	"number" text NOT NULL,
	"issued_on" date NOT NULL,
	"due_on" date NOT NULL,
	"paid_on" date,
	"amount_pence" integer NOT NULL,
	"status" text NOT NULL,
	"notes" text,
	CONSTRAINT "invoices_amount_ck" CHECK ("invoices"."amount_pence" > 0),
	CONSTRAINT "invoices_status_ck" CHECK ("invoices"."status" IN ('draft','sent','paid','void')),
	CONSTRAINT "invoices_dates_ck" CHECK ("invoices"."due_on" >= "invoices"."issued_on" AND ("invoices"."paid_on" IS NULL OR "invoices"."paid_on" >= "invoices"."issued_on")),
	CONSTRAINT "invoices_payment_ck" CHECK (("invoices"."status" = 'paid') = ("invoices"."paid_on" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "tax_payments" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"tax_year" text NOT NULL,
	"kind" text NOT NULL,
	"paid_on" date NOT NULL,
	"amount_pence" integer NOT NULL,
	CONSTRAINT "tax_payments_amount_ck" CHECK ("tax_payments"."amount_pence" > 0),
	CONSTRAINT "tax_payments_year_ck" CHECK ("tax_payments"."tax_year" ~ '^20[0-9]{2}/[0-9]{2}$'),
	CONSTRAINT "tax_payments_kind_ck" CHECK ("tax_payments"."kind" IN ('payment_on_account_1','payment_on_account_2','balancing','other'))
);
--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "tax_pot_account_id" text;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "previous_year_liability_pence_by_year" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "tax_collected_at_source_pence_by_year" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "mtd_qualifying_income_pence_by_year" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "business_expenses" ADD CONSTRAINT "business_expenses_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clients" ADD CONSTRAINT "clients_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_payments" ADD CONSTRAINT "tax_payments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "business_expenses_user_idx" ON "business_expenses" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "clients_user_idx" ON "clients" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "invoices_user_idx" ON "invoices" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "invoices_user_number_unique" ON "invoices" USING btree ("user_id","number");--> statement-breakpoint
CREATE INDEX "tax_payments_user_idx" ON "tax_payments" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_tax_pot_account_id_accounts_id_fk" FOREIGN KEY ("tax_pot_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;