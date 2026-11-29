ALTER TABLE "dossier" ADD COLUMN "writing_status" text DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE "dossier" ADD COLUMN "writing_error" text;--> statement-breakpoint
ALTER TABLE "dossier" ADD COLUMN "writing_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dossier" ADD CONSTRAINT "dossier_writing_status_check" CHECK ("dossier"."writing_status" in ('idle', 'queued', 'running', 'failed'));