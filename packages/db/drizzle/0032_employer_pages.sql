CREATE TABLE "employer_page" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ats" text NOT NULL,
	"name" text NOT NULL,
	"board" text NOT NULL,
	"instance" integer,
	"site" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"status" text,
	"read_count" integer,
	"found_count" integer,
	"checked_at" timestamp with time zone,
	CONSTRAINT "employer_page_ats_check" CHECK ("employer_page"."ats" in ('workday', 'greenhouse', 'lever')),
	CONSTRAINT "employer_page_board_check" CHECK ("employer_page"."board" ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'),
	CONSTRAINT "employer_page_site_check" CHECK ("employer_page"."site" is null or "employer_page"."site" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$'),
	CONSTRAINT "employer_page_instance_check" CHECK ("employer_page"."instance" is null or "employer_page"."instance" between 1 and 999),
	CONSTRAINT "employer_page_workday_check" CHECK (("employer_page"."ats" = 'workday') = ("employer_page"."instance" is not null and "employer_page"."site" is not null)),
	CONSTRAINT "employer_page_name_check" CHECK (char_length("employer_page"."name") between 1 and 120),
	CONSTRAINT "employer_page_status_check" CHECK ("employer_page"."status" is null or "employer_page"."status" in ('ok', 'not_found', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "employer_page" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "source_run" DROP CONSTRAINT "source_run_skip_reason_check";--> statement-breakpoint
ALTER TABLE "employer_page" ADD CONSTRAINT "employer_page_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "employer_page_user_board_idx" ON "employer_page" USING btree ("user_id","ats","board",coalesce("site", ''));--> statement-breakpoint
ALTER TABLE "source_run" ADD CONSTRAINT "source_run_skip_reason_check" CHECK ("source_run"."skip_reason" is null or "source_run"."skip_reason" in ('disabled', 'commercial_mode', 'cooldown', 'missing_key', 'no_keywords', 'quota', 'pass_budget', 'no_mailbox', 'no_employer_pages'));--> statement-breakpoint
CREATE POLICY "employer_page_owner" ON "employer_page" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);