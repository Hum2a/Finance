CREATE TABLE "credit_cards" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"issuer" text NOT NULL,
	"colour" text DEFAULT '#386b52' NOT NULL,
	"network" text DEFAULT 'visa' NOT NULL,
	"last_four" text,
	"credit_limit_pence" integer NOT NULL,
	"opened_on" date NOT NULL,
	"opening_recorded_on" date NOT NULL,
	"opening_balance_pence" integer DEFAULT 0 NOT NULL,
	"opening_balance_timing" text DEFAULT 'closing' NOT NULL,
	"purchase_apr_bps" integer DEFAULT 0 NOT NULL,
	"balance_transfer_apr_bps" integer,
	"purchase_promo_apr_bps" integer,
	"purchase_promo_ends_on" date,
	"transfer_promo_apr_bps" integer,
	"transfer_promo_ends_on" date,
	"statement_day" integer,
	"payment_due_days" integer DEFAULT 25 NOT NULL,
	"direct_debit" text DEFAULT 'none' NOT NULL,
	"direct_debit_amount_pence" integer,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "credit_cards_limit_ck" CHECK (credit_limit_pence > 0),
	CONSTRAINT "credit_cards_apr_ck" CHECK (purchase_apr_bps between 0 and 99999),
	CONSTRAINT "credit_cards_last_four_ck" CHECK (last_four is null or last_four ~ '^[0-9]{4}$'),
	CONSTRAINT "credit_cards_status_ck" CHECK (status in ('active','frozen','closed')),
	CONSTRAINT "credit_cards_dates_ck" CHECK (opening_recorded_on >= opened_on)
);
--> statement-breakpoint
CREATE TABLE "credit_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"card_id" text NOT NULL,
	"kind" text NOT NULL,
	"amount_pence" integer NOT NULL,
	"posted_on" date NOT NULL,
	"status" text DEFAULT 'posted' NOT NULL,
	"merchant" text,
	"category" text,
	"note" text,
	"statement_id" text,
	"funding_account_id" text,
	"debited_on" date,
	"contribution_id" text,
	"transfer_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_entries_kind_ck" CHECK (kind in ('purchase','payment','refund','interest','fee','cash_advance','transfer_in','transfer_out','adjustment')),
	CONSTRAINT "credit_entries_status_ck" CHECK (status in ('posted','pending','planned')),
	CONSTRAINT "credit_entries_amount_ck" CHECK (amount_pence <> 0 and (kind = 'adjustment' or (kind in ('payment','refund','transfer_out') and amount_pence < 0) or (kind in ('purchase','interest','fee','cash_advance','transfer_in') and amount_pence > 0)))
);
--> statement-breakpoint
CREATE TABLE "credit_statements" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"card_id" text NOT NULL,
	"statement_on" date NOT NULL,
	"due_on" date NOT NULL,
	"balance_pence" integer NOT NULL,
	"minimum_pence" integer NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_statements_due_ck" CHECK (due_on > statement_on),
	CONSTRAINT "credit_statements_minimum_ck" CHECK (minimum_pence >= 0 and minimum_pence <= greatest(0, balance_pence))
);
--> statement-breakpoint
ALTER TABLE "contributions" DROP CONSTRAINT "contributions_kind_ck";--> statement-breakpoint
ALTER TABLE "credit_cards" ADD CONSTRAINT "credit_cards_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_card_id_credit_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."credit_cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_statement_id_credit_statements_id_fk" FOREIGN KEY ("statement_id") REFERENCES "public"."credit_statements"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_funding_account_id_accounts_id_fk" FOREIGN KEY ("funding_account_id") REFERENCES "public"."accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_entries" ADD CONSTRAINT "credit_entries_contribution_id_contributions_id_fk" FOREIGN KEY ("contribution_id") REFERENCES "public"."contributions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_statements" ADD CONSTRAINT "credit_statements_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_statements" ADD CONSTRAINT "credit_statements_card_id_credit_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."credit_cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "credit_cards_user_idx" ON "credit_cards" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "credit_entries_user_card_day_idx" ON "credit_entries" USING btree ("user_id","card_id","posted_on");--> statement-breakpoint
CREATE INDEX "credit_entries_transfer_idx" ON "credit_entries" USING btree ("user_id","transfer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "credit_entries_contribution_uidx" ON "credit_entries" USING btree ("contribution_id") WHERE "credit_entries"."contribution_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_statements_card_day_uidx" ON "credit_statements" USING btree ("card_id","statement_on");--> statement-breakpoint
CREATE INDEX "credit_statements_user_due_idx" ON "credit_statements" USING btree ("user_id","due_on");--> statement-breakpoint
ALTER TABLE "contributions" ADD CONSTRAINT "contributions_kind_ck" CHECK (kind in ('deposit', 'withdrawal', 'interest', 'fee', 'transfer_in', 'transfer_out', 'adjustment', 'card_payment'));