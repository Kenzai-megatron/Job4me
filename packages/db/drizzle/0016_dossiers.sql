CREATE TABLE "dossier" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"offer_id" uuid,
	"offer_title" text NOT NULL,
	"offer_company" text,
	"master_cv_id" uuid,
	"language" text DEFAULT 'fr' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"relevance" jsonb NOT NULL,
	CONSTRAINT "dossier_language_check" CHECK ("dossier"."language" in ('fr', 'nl', 'en')),
	CONSTRAINT "dossier_status_check" CHECK ("dossier"."status" in ('draft', 'ready')),
	CONSTRAINT "dossier_offer_title_check" CHECK (char_length("dossier"."offer_title") between 1 and 300)
);
--> statement-breakpoint
ALTER TABLE "dossier" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "document" ADD COLUMN "dossier_id" uuid;--> statement-breakpoint
ALTER TABLE "dossier" ADD CONSTRAINT "dossier_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier" ADD CONSTRAINT "dossier_offer_id_offer_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dossier" ADD CONSTRAINT "dossier_master_cv_id_master_cv_id_fk" FOREIGN KEY ("master_cv_id") REFERENCES "public"."master_cv"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dossier_offer_idx" ON "dossier" USING btree ("offer_id");--> statement-breakpoint
CREATE INDEX "dossier_user_idx" ON "dossier" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_dossier_id_dossier_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."dossier"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "document_dossier_idx" ON "document" USING btree ("dossier_id","kind");--> statement-breakpoint
ALTER TABLE "document" ADD CONSTRAINT "document_owner_check" CHECK (("document"."master_cv_id" is null) <> ("document"."dossier_id" is null));--> statement-breakpoint
CREATE POLICY "dossier_owner" ON "dossier" AS PERMISSIVE FOR ALL TO public USING (user_id = nullif(current_setting('app.user_id', true), '')::uuid) WITH CHECK (user_id = nullif(current_setting('app.user_id', true), '')::uuid);