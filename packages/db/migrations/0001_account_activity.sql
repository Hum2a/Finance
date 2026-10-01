ALTER TABLE contributions ADD COLUMN kind text NOT NULL DEFAULT 'deposit';
--> statement-breakpoint
ALTER TABLE contributions ADD COLUMN affects_balance boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE contributions ADD COLUMN is_planned boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE contributions ADD COLUMN transfer_id text;
--> statement-breakpoint
ALTER TABLE contributions ADD COLUMN isa_treatment text NOT NULL DEFAULT 'none';
--> statement-breakpoint
UPDATE contributions SET kind = CASE WHEN amount_pence < 0 THEN 'withdrawal' ELSE 'deposit' END,
  isa_treatment = CASE WHEN is_isa_subscription AND amount_pence < 0 THEN 'flexible_withdrawal' WHEN is_isa_subscription THEN 'subscription' ELSE 'none' END;
--> statement-breakpoint
ALTER TABLE contributions ADD CONSTRAINT contributions_kind_ck CHECK (kind IN ('deposit', 'withdrawal', 'interest', 'fee', 'transfer_in', 'transfer_out', 'adjustment'));
--> statement-breakpoint
ALTER TABLE contributions ADD CONSTRAINT contributions_isa_treatment_ck CHECK (isa_treatment IN ('none', 'subscription', 'flexible_withdrawal', 'flexible_replacement'));
--> statement-breakpoint
CREATE INDEX contributions_account_day_idx ON contributions (user_id, account_id, contributed_on);
--> statement-breakpoint
CREATE INDEX contributions_transfer_idx ON contributions (user_id, transfer_id);
--> statement-breakpoint
