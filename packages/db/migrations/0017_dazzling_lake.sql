ALTER TABLE "user_settings" ADD COLUMN "salary_gross_pence_by_year" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "salary_paye_pence_by_year" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "salary_entry_by_year" jsonb DEFAULT '{}'::jsonb NOT NULL;