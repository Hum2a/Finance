ALTER TABLE "payroll_payments" ADD COLUMN "amounts_estimated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_sources" ADD COLUMN "salary_estimate" jsonb;