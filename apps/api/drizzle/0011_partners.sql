CREATE TYPE "public"."partner_kind" AS ENUM('client', 'supplier', 'both');--> statement-breakpoint
CREATE TABLE "partners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" "partner_kind" NOT NULL,
	"name" text NOT NULL,
	"matricule_fiscal" text,
	"address" text,
	"rs_code" text,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "partners_tenant_mf" ON "partners" USING btree ("tenant_id","matricule_fiscal") WHERE "partners"."matricule_fiscal" is not null;--> statement-breakpoint
CREATE INDEX "partners_tenant_name" ON "partners" USING btree ("tenant_id","name");