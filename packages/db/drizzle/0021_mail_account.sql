CREATE TABLE "mail_account" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"provider" text NOT NULL,
	"address" text NOT NULL,
	"scopes" text[] NOT NULL,
	"refresh_token_ciphertext" "bytea" NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"linked_at" timestamp with time zone NOT NULL,
	"last_used_at" timestamp with time zone,
	"invalid_at" timestamp with time zone,
	CONSTRAINT "mail_account_provider_check" CHECK ("mail_account"."provider" in ('gmail')),
	CONSTRAINT "mail_account_address_check" CHECK (char_length("mail_account"."address") between 3 and 254)
);
--> statement-breakpoint
ALTER TABLE "mail_account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "one_time_token" DROP CONSTRAINT "one_time_token_purpose_check";--> statement-breakpoint
ALTER TABLE "one_time_token" ADD COLUMN "secret_ciphertext" "bytea";--> statement-breakpoint
ALTER TABLE "mail_account" ADD CONSTRAINT "mail_account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mail_account_user_idx" ON "mail_account" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "one_time_token" ADD CONSTRAINT "one_time_token_purpose_check" CHECK ("one_time_token"."purpose" in ('enrollment', 'mail_link'));--> statement-breakpoint
CREATE POLICY "mail_account_owner" ON "mail_account" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);