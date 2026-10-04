ALTER TYPE "public"."account_type" ADD VALUE 'pension_workplace';--> statement-breakpoint
ALTER TYPE "public"."account_type" ADD VALUE 'pension_sipp';--> statement-breakpoint
ALTER TYPE "public"."account_type" ADD VALUE 'loan';--> statement-breakpoint
ALTER TYPE "public"."account_type" ADD VALUE 'student_loan';--> statement-breakpoint
ALTER TYPE "public"."account_type" ADD VALUE 'mortgage';--> statement-breakpoint
ALTER TYPE "public"."account_type" ADD VALUE 'other_liability';--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "stale_after_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "apr_bps" integer;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "monthly_payment_pence" integer;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "ends_on" date;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_stale_after_days_ck" CHECK (stale_after_days between 1 and 3660);--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_apr_bps_ck" CHECK (apr_bps is null or apr_bps between 0 and 100000);--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_monthly_payment_ck" CHECK (monthly_payment_pence is null or monthly_payment_pence >= 0);