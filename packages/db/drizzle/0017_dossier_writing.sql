ALTER TABLE "ai_call" DROP CONSTRAINT "ai_call_usage_check";--> statement-breakpoint
ALTER TABLE "dossier" ADD COLUMN "writing_status" text DEFAULT 'idle' NOT NULL;--> statement-breakpoint
ALTER TABLE "dossier" ADD COLUMN "writing_error" text;--> statement-breakpoint
ALTER TABLE "dossier" ADD COLUMN "writing_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_usage_check" CHECK ("ai_call"."usage" in ('cv_structuring', 'keywords', 'scoring_quick', 'scoring_detailed', 'scoring_benchmark', 'document_writing', 'document_check'));--> statement-breakpoint
ALTER TABLE "dossier" ADD CONSTRAINT "dossier_writing_status_check" CHECK ("dossier"."writing_status" in ('idle', 'queued', 'running', 'failed'));