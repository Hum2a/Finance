ALTER TABLE "credit_cards" ADD COLUMN "repayment_planning" jsonb;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD COLUMN "repayment_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "credit_cards" ADD CONSTRAINT "credit_cards_repayment_version_ck" CHECK (repayment_version > 0);--> statement-breakpoint
ALTER TABLE "credit_cards" ADD CONSTRAINT "credit_cards_repayment_planning_ck" CHECK (repayment_planning is null or jsonb_typeof(repayment_planning) = 'object');