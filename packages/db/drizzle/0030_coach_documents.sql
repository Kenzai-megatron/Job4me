CREATE TABLE "coach_document" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"application_id" uuid,
	"status" text DEFAULT 'queued' NOT NULL,
	"error_code" text,
	"content" jsonb,
	CONSTRAINT "coach_document_kind_check" CHECK ("coach_document"."kind" in ('interview_prep', 'follow_up_draft', 'strategy_note')),
	CONSTRAINT "coach_document_status_check" CHECK ("coach_document"."status" in ('queued', 'running', 'done', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "coach_document" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "application" ADD COLUMN "follow_up_body" text;--> statement-breakpoint
ALTER TABLE "coach_document" ADD CONSTRAINT "coach_document_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coach_document" ADD CONSTRAINT "coach_document_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coach_document_user_idx" ON "coach_document" USING btree ("user_id","kind","created_at");--> statement-breakpoint
CREATE INDEX "coach_document_application_idx" ON "coach_document" USING btree ("application_id");--> statement-breakpoint
CREATE POLICY "coach_document_owner" ON "coach_document" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);