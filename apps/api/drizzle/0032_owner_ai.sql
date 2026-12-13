ALTER TABLE "tenants" ADD COLUMN "ai_reading_enabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "ai_reading_enabled_by" uuid;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "default_tax_code" text;--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_ai_reading_enabled_by_users_id_fk" FOREIGN KEY ("ai_reading_enabled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;