ALTER TABLE "accounts" ADD COLUMN "interest_payment" text DEFAULT 'monthly' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "tax_band_by_year" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user_settings" ADD COLUMN "other_income_pence_by_year" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
-- Existing term accounts had no payment preference; preserve their maturity convention.
UPDATE "accounts" SET "interest_payment" = 'at_maturity' WHERE "type" IN ('fixed_term', 'regular_saver');
