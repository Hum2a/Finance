CREATE TABLE "credit_balance_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"card_id" text NOT NULL,
	"recorded_on" date NOT NULL,
	"balance_pence" integer NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credit_balance_snapshots_source_ck" CHECK (source in ('manual','emma','api'))
);
--> statement-breakpoint
ALTER TABLE "credit_balance_snapshots" ADD CONSTRAINT "credit_balance_snapshots_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credit_balance_snapshots" ADD CONSTRAINT "credit_balance_snapshots_card_id_credit_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."credit_cards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "credit_balance_snapshots_card_day_uidx" ON "credit_balance_snapshots" USING btree ("card_id","recorded_on");--> statement-breakpoint
CREATE INDEX "credit_balance_snapshots_user_card_day_idx" ON "credit_balance_snapshots" USING btree ("user_id","card_id","recorded_on");--> statement-breakpoint
-- Hand-written, following 0018: forced owner row security plus the app grant.
GRANT SELECT, INSERT, UPDATE, DELETE ON "credit_balance_snapshots" TO finance_app;--> statement-breakpoint
ALTER TABLE "credit_balance_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "credit_balance_snapshots" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY credit_balance_snapshots_isolation ON "credit_balance_snapshots" FOR ALL USING (user_id = nullif(current_setting('app.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), ''));
