CREATE TABLE "reference_rates" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"rate_bps" integer NOT NULL,
	"effective_from" date NOT NULL,
	CONSTRAINT "reference_rates_rate_bps_ck" CHECK (rate_bps >= 0),
	CONSTRAINT "reference_rates_kind_ck" CHECK (kind in ('boe_base', 'benchmark_easy_access', 'benchmark_notice', 'benchmark_cash_isa', 'benchmark_fixed_1y'))
);
--> statement-breakpoint
ALTER TABLE "reference_rates" ADD CONSTRAINT "reference_rates_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reference_rates_user_id_idx" ON "reference_rates" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "reference_rates_user_kind_day_uidx" ON "reference_rates" USING btree ("user_id","kind","effective_from");