CREATE TABLE "bill_allocations" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"occurrence_id" text NOT NULL,
	"transaction_id" text,
	"credit_entry_id" text,
	"amount_pence" integer NOT NULL,
	"kind" text NOT NULL,
	CONSTRAINT "bill_allocations_amount_ck" CHECK (amount_pence > 0),
	CONSTRAINT "bill_allocations_source_ck" CHECK ((transaction_id is not null)::int + (credit_entry_id is not null)::int = 1),
	CONSTRAINT "bill_allocations_kind_ck" CHECK (kind in ('payment','refund','reimbursement'))
);
--> statement-breakpoint
CREATE TABLE "bill_attention" (
	"id" text NOT NULL,
	"user_id" text NOT NULL,
	"until" date,
	"dismissed" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bill_occurrences" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"bill_id" text NOT NULL,
	"revision_id" text NOT NULL,
	"ordinal" integer NOT NULL,
	"original_on" date NOT NULL,
	"due_on" date NOT NULL,
	"amount_pence" integer,
	"disposition" text DEFAULT 'normal' NOT NULL,
	"settled" boolean DEFAULT false NOT NULL,
	"note" text,
	CONSTRAINT "bill_occurrences_amount_ck" CHECK (amount_pence is null or amount_pence >= 0),
	CONSTRAINT "bill_occurrences_status_ck" CHECK (disposition in ('normal','skipped','waived','failed','unpaid'))
);
--> statement-breakpoint
CREATE TABLE "bill_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"bill_id" text NOT NULL,
	"effective_from" date NOT NULL,
	"config" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"archived_at" text,
	CONSTRAINT "bills_type_ck" CHECK (type in ('bill','subscription','one_off'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "bill_attention_user_key" ON "bill_attention" USING btree ("user_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "bill_occurrences_owner_id" ON "bill_occurrences" USING btree ("user_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "bill_revisions_owner_id" ON "bill_revisions" USING btree ("user_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "bill_revision_day" ON "bill_revisions" USING btree ("user_id","bill_id","effective_from");
--> statement-breakpoint
CREATE UNIQUE INDEX "bills_owner_id" ON "bills" USING btree ("user_id","id");
--> statement-breakpoint
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_credit_entry_id_credit_entries_id_fk" FOREIGN KEY ("credit_entry_id") REFERENCES "public"."credit_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_user_id_occurrence_id_bill_occurrences_user_id_id_fk" FOREIGN KEY ("user_id","occurrence_id") REFERENCES "public"."bill_occurrences"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_attention" ADD CONSTRAINT "bill_attention_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_occurrences" ADD CONSTRAINT "bill_occurrences_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_occurrences" ADD CONSTRAINT "bill_occurrences_user_id_bill_id_bills_user_id_id_fk" FOREIGN KEY ("user_id","bill_id") REFERENCES "public"."bills"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_occurrences" ADD CONSTRAINT "bill_occurrences_user_id_revision_id_bill_revisions_user_id_id_fk" FOREIGN KEY ("user_id","revision_id") REFERENCES "public"."bill_revisions"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_revisions" ADD CONSTRAINT "bill_revisions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_revisions" ADD CONSTRAINT "bill_revisions_user_id_bill_id_bills_user_id_id_fk" FOREIGN KEY ("user_id","bill_id") REFERENCES "public"."bills"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE bills FORCE ROW LEVEL SECURITY;
CREATE POLICY bills_owner_policy ON bills FOR ALL TO finance_app USING (user_id = current_setting('app.user_id', true)) WITH CHECK (user_id = current_setting('app.user_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON bills TO finance_app;--> statement-breakpoint
ALTER TABLE bill_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY bill_revisions_owner_policy ON bill_revisions FOR ALL TO finance_app USING (user_id = current_setting('app.user_id', true)) WITH CHECK (user_id = current_setting('app.user_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON bill_revisions TO finance_app;--> statement-breakpoint
ALTER TABLE bill_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_occurrences FORCE ROW LEVEL SECURITY;
CREATE POLICY bill_occurrences_owner_policy ON bill_occurrences FOR ALL TO finance_app USING (user_id = current_setting('app.user_id', true)) WITH CHECK (user_id = current_setting('app.user_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON bill_occurrences TO finance_app;--> statement-breakpoint
ALTER TABLE bill_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_allocations FORCE ROW LEVEL SECURITY;
CREATE POLICY bill_allocations_owner_policy ON bill_allocations FOR ALL TO finance_app USING (user_id = current_setting('app.user_id', true)) WITH CHECK (user_id = current_setting('app.user_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON bill_allocations TO finance_app;--> statement-breakpoint
ALTER TABLE bill_attention ENABLE ROW LEVEL SECURITY;
ALTER TABLE bill_attention FORCE ROW LEVEL SECURITY;
CREATE POLICY bill_attention_owner_policy ON bill_attention FOR ALL TO finance_app USING (user_id = current_setting('app.user_id', true)) WITH CHECK (user_id = current_setting('app.user_id', true));
GRANT SELECT, INSERT, UPDATE, DELETE ON bill_attention TO finance_app;
