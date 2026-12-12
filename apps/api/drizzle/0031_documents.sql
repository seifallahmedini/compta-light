CREATE TYPE "public"."document_kind" AS ENUM('receipt', 'teif_purchase', 'teif_sale');--> statement-breakpoint
CREATE TABLE "documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" "document_kind" NOT NULL,
	"original_name" text NOT NULL,
	"mime" text NOT NULL,
	"size" integer NOT NULL,
	"file_hash" text NOT NULL,
	"content" "bytea" NOT NULL,
	"suggestions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"import_id" uuid,
	"entry_id" uuid,
	"bank_line_id" uuid,
	"discarded_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documents_one_target" CHECK ("documents"."entry_id" is null or "documents"."bank_line_id" is null)
);
--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_import_id_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_entry_id_journal_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."journal_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_bank_line_id_bank_lines_id_fk" FOREIGN KEY ("bank_line_id") REFERENCES "public"."bank_lines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "documents_tenant_hash" ON "documents" USING btree ("tenant_id","file_hash");--> statement-breakpoint
CREATE INDEX "documents_tenant_entry" ON "documents" USING btree ("tenant_id","entry_id");--> statement-breakpoint
CREATE INDEX "documents_tenant_bank_line" ON "documents" USING btree ("tenant_id","bank_line_id");--> statement-breakpoint
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON documents TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
-- A document is evidence: the file is never rewritten, only what it justifies changes.
REVOKE UPDATE ON documents FROM app_user;
--> statement-breakpoint
GRANT UPDATE (kind, suggestions, import_id, entry_id, bank_line_id, discarded_at) ON documents TO app_user;
