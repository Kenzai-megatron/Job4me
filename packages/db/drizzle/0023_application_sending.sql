ALTER TABLE "application" ADD COLUMN "approved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "held_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "held_reasons" jsonb;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "sending_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "sent_to" text;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "sent_in_test_mode" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "sent_versions" jsonb;