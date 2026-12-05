ALTER TABLE imports ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON imports TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
-- An imported file is evidence: it is never rewritten, only its link to the draft changes.
REVOKE UPDATE ON imports FROM app_user;
--> statement-breakpoint
GRANT UPDATE (entry_id) ON imports TO app_user;
