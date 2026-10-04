CREATE TABLE "notification_log" (
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"sent_on" date NOT NULL,
	"channel" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"notifications" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"notification_lease_until" timestamp with time zone,
	"notification_lease_token" text
);
--> statement-breakpoint
ALTER TABLE "notification_log" ADD CONSTRAINT "notification_log_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_log_user_key_unique" ON "notification_log" USING btree ("user_id","key");
--> statement-breakpoint
-- The original audit check is maintained in SQL; allow the new notification event.
ALTER TABLE "audit_events" DROP CONSTRAINT "audit_events_action_ck";
--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_action_ck" CHECK (action in ('login', 'otp_requested', 'bulk_update', 'delete', 'restore', 'notification_sent'));
