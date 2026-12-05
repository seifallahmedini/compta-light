ALTER TABLE bank_accounts ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON bank_accounts TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
ALTER TABLE bank_lines ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON bank_lines TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
ALTER TABLE bank_accounts ADD CONSTRAINT bank_accounts_currency CHECK (currency ~ '^[A-Z]{3}$');
--> statement-breakpoint
-- A bank line is evidence from the bank: only its matching status and entry may change.
REVOKE UPDATE ON bank_lines FROM app_user;
--> statement-breakpoint
GRANT UPDATE (status, entry_id) ON bank_lines TO app_user;
--> statement-breakpoint
GRANT UPDATE (confirmed_at) ON imports TO app_user;
--> statement-breakpoint
GRANT UPDATE (details) ON imports TO app_user;
