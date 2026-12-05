ALTER TABLE partners ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON partners TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
ALTER TABLE partners ADD CONSTRAINT partners_mf_canonical
  CHECK (matricule_fiscal IS NULL OR matricule_fiscal ~ '^[0-9]{7}[A-Z]{3}[0-9]{3}$');
--> statement-breakpoint
-- An entry line can name the customer or supplier it concerns (column added in step 14).
ALTER TABLE entry_lines ADD CONSTRAINT entry_lines_partner_fk
  FOREIGN KEY (partner_id) REFERENCES partners(id);
