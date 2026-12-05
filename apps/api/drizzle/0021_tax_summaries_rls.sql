ALTER TABLE tax_summaries ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON tax_summaries TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
-- A declared summary is never edited: it is replaced only by unlocking and locking again.
REVOKE UPDATE ON tax_summaries FROM app_user;
--> statement-breakpoint
ALTER TABLE tax_summaries ADD CONSTRAINT tax_summaries_month_format CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
