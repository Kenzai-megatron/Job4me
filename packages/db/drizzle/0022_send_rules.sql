CREATE TABLE "send_rules" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"automatic" boolean DEFAULT false NOT NULL,
	"test_mode" boolean DEFAULT true NOT NULL,
	"min_score" integer NOT NULL,
	"window_days" integer[] NOT NULL,
	"window_start_hour" integer NOT NULL,
	"window_end_hour" integer NOT NULL,
	"cancel_delay_minutes" integer NOT NULL,
	"company_interval_days" integer NOT NULL,
	"excluded_keywords" text[] DEFAULT '{}' NOT NULL,
	"attach_docx" boolean DEFAULT false NOT NULL,
	"stopped_at" timestamp with time zone,
	"suspended_at" timestamp with time zone,
	CONSTRAINT "send_rules_min_score_check" CHECK ("send_rules"."min_score" between 0 and 100),
	CONSTRAINT "send_rules_window_check" CHECK ("send_rules"."window_start_hour" between 0 and 23 and "send_rules"."window_end_hour" between 1 and 24 and "send_rules"."window_start_hour" < "send_rules"."window_end_hour")
);
--> statement-breakpoint
ALTER TABLE "send_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "send_rules" ADD CONSTRAINT "send_rules_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "send_rules_user_idx" ON "send_rules" USING btree ("user_id");--> statement-breakpoint
CREATE POLICY "send_rules_owner" ON "send_rules" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);