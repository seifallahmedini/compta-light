-- Tokens are read on the system path only (accepting happens before any session exists).
REVOKE ALL ON invitations FROM app_user;
--> statement-breakpoint
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE invitations ADD CONSTRAINT invitations_email_lower CHECK (email = lower(email));
--> statement-breakpoint
-- Defence in depth if a grant is ever added by mistake.
CREATE POLICY tenant_isolation ON invitations TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
