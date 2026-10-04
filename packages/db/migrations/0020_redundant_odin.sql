CREATE TABLE "payroll_payments" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"source_id" text NOT NULL,
	"paid_on" date NOT NULL,
	"period_month" text,
	"net_pence" integer,
	"gross_pence" integer,
	"paye_pence" integer,
	"notes" text,
	CONSTRAINT "payroll_payments_period_ck" CHECK ("payroll_payments"."period_month" IS NULL OR "payroll_payments"."period_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "payroll_payments_amount_ck" CHECK (("payroll_payments"."net_pence" IS NULL OR "payroll_payments"."net_pence" >= 0) AND ("payroll_payments"."gross_pence" IS NULL OR "payroll_payments"."gross_pence" >= 0) AND ("payroll_payments"."paye_pence" IS NULL OR "payroll_payments"."paye_pence" >= 0) AND (COALESCE("payroll_payments"."net_pence",0) > 0 OR COALESCE("payroll_payments"."gross_pence",0) > 0) AND ("payroll_payments"."gross_pence" IS NULL OR "payroll_payments"."paye_pence" IS NULL OR "payroll_payments"."paye_pence" <= "payroll_payments"."gross_pence"))
);
--> statement-breakpoint
CREATE TABLE "payroll_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"started_on" date NOT NULL,
	"ended_on" date,
	"schedule" text NOT NULL,
	"pay_day" integer NOT NULL,
	"usual_net_pence" integer,
	"usual_gross_pence" integer,
	"usual_paye_pence" integer,
	"archived_at" timestamp with time zone,
	CONSTRAINT "payroll_sources_kind_ck" CHECK ("payroll_sources"."kind" IN ('job','payroll_contract')),
	CONSTRAINT "payroll_sources_schedule_ck" CHECK ("payroll_sources"."schedule" IN ('monthly','ad_hoc')),
	CONSTRAINT "payroll_sources_day_ck" CHECK ("payroll_sources"."pay_day" BETWEEN 1 AND 31),
	CONSTRAINT "payroll_sources_dates_ck" CHECK ("payroll_sources"."ended_on" IS NULL OR "payroll_sources"."ended_on" >= "payroll_sources"."started_on"),
	CONSTRAINT "payroll_sources_amount_ck" CHECK (("payroll_sources"."usual_net_pence" IS NULL OR "payroll_sources"."usual_net_pence" >= 0) AND ("payroll_sources"."usual_gross_pence" IS NULL OR "payroll_sources"."usual_gross_pence" >= 0) AND ("payroll_sources"."usual_paye_pence" IS NULL OR "payroll_sources"."usual_paye_pence" >= 0))
);
--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "salary_record_mode_by_year" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_sources_owner_id_unique" ON "payroll_sources" USING btree ("user_id","id");
--> statement-breakpoint
ALTER TABLE "payroll_payments" ADD CONSTRAINT "payroll_payments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_payments" ADD CONSTRAINT "payroll_payments_user_id_source_id_payroll_sources_user_id_id_fk" FOREIGN KEY ("user_id","source_id") REFERENCES "public"."payroll_sources"("user_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_sources" ADD CONSTRAINT "payroll_sources_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payroll_payments_month_unique" ON "payroll_payments" USING btree ("user_id","source_id","period_month");--> statement-breakpoint
CREATE INDEX "payroll_payments_user_date_idx" ON "payroll_payments" USING btree ("user_id","paid_on");--> statement-breakpoint

--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "payroll_sources", "payroll_payments" TO finance_app;
--> statement-breakpoint
ALTER TABLE "payroll_sources" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payroll_sources" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY payroll_sources_owner ON "payroll_sources" USING (user_id = nullif(current_setting('app.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), ''));
--> statement-breakpoint
ALTER TABLE "payroll_payments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "payroll_payments" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY payroll_payments_owner ON "payroll_payments" USING (user_id = nullif(current_setting('app.user_id', true), '')) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), ''));
