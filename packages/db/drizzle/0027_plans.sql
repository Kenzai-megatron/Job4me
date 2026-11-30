CREATE TABLE "quota_usage" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"week_start" timestamp with time zone NOT NULL,
	"ref" uuid NOT NULL,
	"plan" text NOT NULL,
	CONSTRAINT "quota_usage_kind_check" CHECK ("quota_usage"."kind" in ('proposed_offer', 'dossier', 'ai_scored_offer')),
	CONSTRAINT "quota_usage_plan_check" CHECK ("quota_usage"."plan" in ('basic', 'premium'))
);
--> statement-breakpoint
ALTER TABLE "quota_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "subscription_event" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"from_plan" text,
	"to_plan" text NOT NULL,
	"price_cents" integer NOT NULL,
	"simulated" boolean DEFAULT true NOT NULL,
	CONSTRAINT "subscription_event_to_check" CHECK ("subscription_event"."to_plan" in ('basic', 'premium')),
	CONSTRAINT "subscription_event_from_check" CHECK ("subscription_event"."from_plan" is null or "subscription_event"."from_plan" in ('basic', 'premium')),
	CONSTRAINT "subscription_event_price_check" CHECK ("subscription_event"."price_cents" >= 0)
);
--> statement-breakpoint
ALTER TABLE "subscription_event" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "subscription" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"plan" text NOT NULL,
	"since" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_plan_check" CHECK ("subscription"."plan" in ('basic', 'premium'))
);
--> statement-breakpoint
ALTER TABLE "subscription" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "quota_usage" ADD CONSTRAINT "quota_usage_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription_event" ADD CONSTRAINT "subscription_event_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "quota_usage_unit_idx" ON "quota_usage" USING btree ("user_id","kind","week_start","ref");--> statement-breakpoint
CREATE INDEX "quota_usage_week_idx" ON "quota_usage" USING btree ("user_id","week_start","kind");--> statement-breakpoint
CREATE INDEX "subscription_event_user_idx" ON "subscription_event" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_user_idx" ON "subscription" USING btree ("user_id");--> statement-breakpoint
CREATE POLICY "quota_usage_owner" ON "quota_usage" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "subscription_event_owner" ON "subscription_event" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "subscription_owner" ON "subscription" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);