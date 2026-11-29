CREATE TABLE "application_event" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"application_id" uuid NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"actor" text NOT NULL,
	"note" text,
	CONSTRAINT "application_event_actor_check" CHECK ("application_event"."actor" in ('user', 'rule', 'service'))
);
--> statement-breakpoint
ALTER TABLE "application_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "application" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"offer_id" uuid,
	"dossier_id" uuid,
	"offer_title" text NOT NULL,
	"offer_company" text,
	"channel" text NOT NULL,
	"status" text NOT NULL,
	"apply_url" text,
	"recipient" text,
	"scheduled_at" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"followed_up_at" timestamp with time zone,
	"gmail_message_id" text,
	"gmail_thread_id" text,
	CONSTRAINT "application_channel_check" CHECK ("application"."channel" in ('mail', 'site')),
	CONSTRAINT "application_status_check" CHECK ("application"."status" in ('to_review', 'ready', 'awaiting_approval', 'scheduled', 'sending', 'to_verify', 'sent', 'followed_up', 'replied', 'interview', 'rejected', 'offer', 'archived')),
	CONSTRAINT "application_offer_title_check" CHECK (char_length("application"."offer_title") between 1 and 300)
);
--> statement-breakpoint
ALTER TABLE "application" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "application_event" ADD CONSTRAINT "application_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_event" ADD CONSTRAINT "application_event_application_id_application_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."application"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application" ADD CONSTRAINT "application_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application" ADD CONSTRAINT "application_offer_id_offer_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application" ADD CONSTRAINT "application_dossier_id_dossier_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossier"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_event_application_idx" ON "application_event" USING btree ("application_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "application_dossier_idx" ON "application" USING btree ("dossier_id");--> statement-breakpoint
CREATE INDEX "application_user_status_idx" ON "application" USING btree ("user_id","status");--> statement-breakpoint
CREATE POLICY "application_event_owner" ON "application_event" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "application_owner" ON "application" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);