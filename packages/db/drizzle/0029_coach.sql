CREATE TABLE "coach_message" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"author" text NOT NULL,
	"text" text DEFAULT '' NOT NULL,
	"actions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'done' NOT NULL,
	"error_code" text,
	CONSTRAINT "coach_message_author_check" CHECK ("coach_message"."author" in ('user', 'coach')),
	CONSTRAINT "coach_message_status_check" CHECK ("coach_message"."status" in ('queued', 'running', 'done', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "coach_message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_call" DROP CONSTRAINT "ai_call_usage_check";--> statement-breakpoint
ALTER TABLE "coach_message" ADD CONSTRAINT "coach_message_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "coach_message_user_idx" ON "coach_message" USING btree ("user_id","created_at");--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_usage_check" CHECK ("ai_call"."usage" in ('cv_structuring', 'keywords', 'scoring_quick', 'scoring_detailed', 'scoring_benchmark', 'document_writing', 'document_check', 'coach_chat', 'coach_interview', 'coach_follow_up', 'coach_strategy', 'coach_check'));--> statement-breakpoint
CREATE POLICY "coach_message_owner" ON "coach_message" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);