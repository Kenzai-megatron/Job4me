ALTER TABLE "session" ADD COLUMN "acting_user_id" uuid;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "is_test" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_acting_user_id_user_id_fk" FOREIGN KEY ("acting_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_acting_user_check" CHECK ("session"."acting_user_id" is null or "session"."acting_user_id" <> "session"."user_id");--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_test_member_check" CHECK (not "user"."is_test" or "user"."role" = 'member');