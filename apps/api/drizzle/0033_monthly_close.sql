ALTER TYPE "public"."document_kind" ADD VALUE 'rs_certificate';--> statement-breakpoint
ALTER TYPE "public"."document_kind" ADD VALUE 'bank_statement';--> statement-breakpoint
CREATE TABLE "rs_certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"partner_id" uuid,
	"payer_name" text NOT NULL,
	"payer_mf" text,
	"month" text NOT NULL,
	"certificate_date" text,
	"reference" text,
	"base" numeric(18, 3) NOT NULL,
	"rate_bp" smallint NOT NULL,
	"amount" numeric(18, 3) NOT NULL,
	"entry_id" uuid,
	"confirmed_by" uuid,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rs_certificates_month_format" CHECK ("rs_certificates"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
	CONSTRAINT "rs_certificates_positive" CHECK ("rs_certificates"."base" > 0 and "rs_certificates"."amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "remote_declaration" boolean;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "month" text;--> statement-breakpoint
ALTER TABLE "rs_certificates" ADD CONSTRAINT "rs_certificates_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rs_certificates" ADD CONSTRAINT "rs_certificates_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rs_certificates" ADD CONSTRAINT "rs_certificates_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rs_certificates" ADD CONSTRAINT "rs_certificates_entry_id_journal_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rs_certificates" ADD CONSTRAINT "rs_certificates_confirmed_by_users_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rs_certificates_document" ON "rs_certificates" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "rs_certificates_tenant_month" ON "rs_certificates" USING btree ("tenant_id","month");--> statement-breakpoint
CREATE INDEX "documents_tenant_month" ON "documents" USING btree ("tenant_id","month");--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_month_format" CHECK ("documents"."month" is null or "documents"."month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_month_for_proofs" CHECK ("documents"."month" is not null or "documents"."kind"::text not in ('rs_certificate', 'bank_statement'));
--> statement-breakpoint
ALTER TABLE rs_certificates ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON rs_certificates TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
-- A certificate is evidence: only the sale it is linked to can change afterwards.
REVOKE UPDATE ON rs_certificates FROM app_user;
--> statement-breakpoint
GRANT UPDATE (entry_id) ON rs_certificates TO app_user;
--> statement-breakpoint
-- The owner may correct the month of a certificate or a statement when confirming it.
GRANT UPDATE (month) ON documents TO app_user;
