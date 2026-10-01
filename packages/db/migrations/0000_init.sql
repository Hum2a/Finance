CREATE TYPE "public"."account_type" AS ENUM('regular_saver', 'easy_access', 'notice', 'fixed_term', 'cash_isa', 'stocks_shares_isa', 'lifetime_isa', 'current_account', 'other');--> statement-breakpoint
CREATE TYPE "public"."isa_type" AS ENUM('cash', 'stocks_shares', 'lifetime', 'innovative_finance');--> statement-breakpoint
CREATE TYPE "public"."account_status" AS ENUM('active', 'matured', 'closed');--> statement-breakpoint
CREATE TYPE "public"."account_source" AS ENUM('manual', 'api');--> statement-breakpoint
CREATE TABLE "public"."user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean NOT NULL,
	"image" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "user_email_unique" UNIQUE("email")
);--> statement-breakpoint
CREATE TABLE "public"."session" (
	"id" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"token" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"user_id" text NOT NULL,
	CONSTRAINT "session_token_unique" UNIQUE("token")
);--> statement-breakpoint
CREATE TABLE "public"."account" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"user_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);--> statement-breakpoint
CREATE TABLE "public"."verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);--> statement-breakpoint
ALTER TABLE "public"."session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE TABLE "public"."providers" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"colour" text NOT NULL,
	"notes" text,
	"archived_at" timestamp with time zone
);--> statement-breakpoint
CREATE TABLE "public"."accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"name" text NOT NULL,
	"type" "public"."account_type" NOT NULL,
	"is_isa" boolean DEFAULT false NOT NULL,
	"isa_type" "public"."isa_type",
	"is_flexible_isa" boolean DEFAULT false NOT NULL,
	"opened_on" date NOT NULL,
	"matures_on" date,
	"notice_days" integer,
	"monthly_limit_pence" integer,
	"deposit_day" integer,
	"status" "public"."account_status" DEFAULT 'active' NOT NULL,
	"source" "public"."account_source" DEFAULT 'manual' NOT NULL,
	"external_id" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "accounts_isa_ck" CHECK ((is_isa = false and isa_type is null and is_flexible_isa = false) or (is_isa = true and isa_type is not null)),
	CONSTRAINT "accounts_notice_days_ck" CHECK (notice_days is null or notice_days >= 1),
	CONSTRAINT "accounts_monthly_limit_ck" CHECK (monthly_limit_pence is null or monthly_limit_pence >= 0),
	CONSTRAINT "accounts_deposit_day_ck" CHECK (deposit_day is null or deposit_day between 1 and 31),
	CONSTRAINT "accounts_sort_order_ck" CHECK (sort_order >= 0)
);--> statement-breakpoint
CREATE TABLE "public"."balance_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"balance_pence" integer NOT NULL,
	"recorded_on" date NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "public"."rate_history" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"aer_bps" integer NOT NULL,
	"effective_from" date NOT NULL,
	"is_bonus" boolean DEFAULT false NOT NULL,
	"bonus_ends_on" date,
	CONSTRAINT "rate_history_aer_bps_ck" CHECK (aer_bps >= 0),
	CONSTRAINT "rate_history_bonus_ck" CHECK ((is_bonus = false and bonus_ends_on is null) or (is_bonus = true and bonus_ends_on is not null))
);--> statement-breakpoint
CREATE TABLE "public"."contributions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"account_id" text NOT NULL,
	"amount_pence" integer NOT NULL,
	"contributed_on" date NOT NULL,
	"tax_year" text NOT NULL,
	"is_isa_subscription" boolean DEFAULT false NOT NULL,
	"note" text,
	CONSTRAINT "contributions_tax_year_ck" CHECK (tax_year ~ '^[0-9]{4}/[0-9]{2}$')
);--> statement-breakpoint
CREATE TABLE "public"."audit_events" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"action" text NOT NULL,
	"entity" text,
	"entity_id" text,
	"detail" text,
	"ip" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_events_action_ck" CHECK (action in ('login', 'otp_requested', 'bulk_update', 'delete', 'restore'))
);--> statement-breakpoint
ALTER TABLE "public"."providers" ADD CONSTRAINT "providers_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."accounts" ADD CONSTRAINT "accounts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."accounts" ADD CONSTRAINT "accounts_provider_id_providers_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."providers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."balance_snapshots" ADD CONSTRAINT "balance_snapshots_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."balance_snapshots" ADD CONSTRAINT "balance_snapshots_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."rate_history" ADD CONSTRAINT "rate_history_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."rate_history" ADD CONSTRAINT "rate_history_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."contributions" ADD CONSTRAINT "contributions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."contributions" ADD CONSTRAINT "contributions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "public"."audit_events" ADD CONSTRAINT "audit_events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "providers_user_name_uidx" ON "public"."providers" USING btree ("user_id","name") WHERE archived_at is null;--> statement-breakpoint
CREATE INDEX "providers_user_id_idx" ON "public"."providers" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "accounts_user_id_idx" ON "public"."accounts" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "accounts_provider_id_idx" ON "public"."accounts" USING btree ("provider_id");--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_user_provider_name_uidx" ON "public"."accounts" USING btree ("user_id","provider_id","name") WHERE archived_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_external_id_uidx" ON "public"."accounts" USING btree ("user_id","source","external_id") WHERE external_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "balance_snapshots_account_day_uidx" ON "public"."balance_snapshots" USING btree ("account_id","recorded_on");--> statement-breakpoint
CREATE INDEX "balance_snapshots_user_id_idx" ON "public"."balance_snapshots" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "rate_history_user_id_idx" ON "public"."rate_history" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "rate_history_account_effective_idx" ON "public"."rate_history" USING btree ("account_id","effective_from");--> statement-breakpoint
CREATE INDEX "contributions_user_id_idx" ON "public"."contributions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "contributions_account_tax_year_idx" ON "public"."contributions" USING btree ("account_id","tax_year");--> statement-breakpoint
CREATE INDEX "audit_events_user_created_idx" ON "public"."audit_events" USING btree ("user_id","created_at");
