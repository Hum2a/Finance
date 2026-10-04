CREATE UNIQUE INDEX "credit_entries_owner_id_uidx" ON "credit_entries" USING btree ("user_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_owner_id_uidx" ON "transactions" USING btree ("user_id","id");
--> statement-breakpoint
ALTER TABLE "bill_allocations" DROP CONSTRAINT "bill_allocations_transaction_id_transactions_id_fk";
--> statement-breakpoint
ALTER TABLE "bill_allocations" DROP CONSTRAINT "bill_allocations_credit_entry_id_credit_entries_id_fk";
--> statement-breakpoint
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_user_id_transaction_id_transactions_user_id_id_fk" FOREIGN KEY ("user_id","transaction_id") REFERENCES "public"."transactions"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_allocations" ADD CONSTRAINT "bill_allocations_user_id_credit_entry_id_credit_entries_user_id_id_fk" FOREIGN KEY ("user_id","credit_entry_id") REFERENCES "public"."credit_entries"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
