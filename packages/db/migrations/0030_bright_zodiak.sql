ALTER TABLE "bill_allocations" DROP CONSTRAINT "bill_allocations_source_ck";--> statement-breakpoint
ALTER TABLE "bill_occurrences" DROP CONSTRAINT "bill_occurrences_status_ck";--> statement-breakpoint
ALTER TABLE "bill_allocations" ADD COLUMN "reconciled_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_source_ck" CHECK ((reconciled_only = true and transaction_id is null and credit_entry_id is null) or (reconciled_only = false and (transaction_id is not null)::int + (credit_entry_id is not null)::int = 1));--> statement-breakpoint
ALTER TABLE "bill_occurrences" ADD CONSTRAINT "bill_occurrences_status_ck" CHECK (disposition in ('normal','skipped','waived','failed','unpaid','superseded'));