ALTER TABLE letterings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON letterings TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
ALTER TABLE lettering_lines ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON lettering_lines TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
GRANT UPDATE (amount_tnd, rate) ON bank_lines TO app_user;
--> statement-breakpoint
-- New application roles for bank matching, for companies created before them.
INSERT INTO system_accounts (tenant_id, role, account_id)
SELECT a.tenant_id, r.role, a.id
FROM (VALUES ('EXCHANGE_GAIN', '756'), ('EXCHANGE_LOSS', '655'), ('INTERNAL_TRANSFER', '58'), ('BANK_FEES', '6278'))
  AS r(role, code)
JOIN accounts a ON a.code = r.code
WHERE NOT EXISTS (SELECT 1 FROM system_accounts s WHERE s.tenant_id = a.tenant_id AND s.role = r.role);
