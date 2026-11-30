CREATE TABLE "ai_budget_hold" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"usage" text NOT NULL,
	"amount_usd" numeric(12, 6) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "ai_budget_hold_amount_check" CHECK ("ai_budget_hold"."amount_usd" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_budget_hold" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ai_call" ADD COLUMN "plan" text;--> statement-breakpoint
ALTER TABLE "ai_budget_hold" ADD CONSTRAINT "ai_budget_hold_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_budget_hold_user_idx" ON "ai_budget_hold" USING btree ("user_id","expires_at");--> statement-breakpoint
CREATE INDEX "ai_call_created_idx" ON "ai_call" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "ai_call" ADD CONSTRAINT "ai_call_plan_check" CHECK ("ai_call"."plan" is null or "ai_call"."plan" in ('basic', 'premium'));--> statement-breakpoint
CREATE POLICY "ai_budget_hold_owner" ON "ai_budget_hold" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);--> statement-breakpoint
-- The global AI cap (ADR 0026, decision D4 of phase 6): what every account spent since a moment,
-- plus the reservations of the calls under way. Row-level security keeps each account to its own
-- rows; this function, owned by the owner of the tables, returns the total alone, never a row.
CREATE FUNCTION "ai_spend_since"("since" timestamp with time zone) RETURNS double precision
	LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
	SELECT coalesce((SELECT sum("cost_usd") FROM "public"."ai_call" WHERE "created_at" >= "since"), 0)::double precision
		+ coalesce((SELECT sum("amount_usd") FROM "public"."ai_budget_hold" WHERE "expires_at" > now()), 0)::double precision
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "ai_spend_since"(timestamp with time zone) FROM PUBLIC;
