ALTER TABLE "application" ADD COLUMN "message_id_header" text;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "follow_up_status" text;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "follow_up_proposed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "follow_up_scheduled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "follow_up_sending_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "follow_up_to" text;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "follow_up_message_id" text;--> statement-breakpoint
ALTER TABLE "application" ADD CONSTRAINT "application_follow_up_status_check" CHECK ("application"."follow_up_status" is null or "application"."follow_up_status" in ('proposed', 'scheduled', 'sending', 'sent', 'to_verify', 'declined'));