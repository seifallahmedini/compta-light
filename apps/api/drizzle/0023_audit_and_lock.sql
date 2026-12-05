ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON audit_events TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
REVOKE UPDATE, DELETE ON audit_events FROM app_user;
--> statement-breakpoint
-- Posting reads the period FOR SHARE: a lock in progress (FOR UPDATE) makes it wait, then see
-- the period locked, so nothing is posted into a month while its summary is being stored.
CREATE OR REPLACE FUNCTION ledger_check_post() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  period_status period_status;
BEGIN
  IF NEW.status <> 'posted' THEN RETURN NEW; END IF;
  SELECT p.status INTO period_status FROM periods p
    WHERE p.tenant_id = NEW.tenant_id AND NEW.entry_date BETWEEN p.start_date AND p.end_date
    FOR SHARE;
  IF period_status IS NULL THEN
    RAISE EXCEPTION 'no fiscal period for %', NEW.entry_date USING ERRCODE = 'check_violation';
  ELSIF period_status = 'locked' THEN
    RAISE EXCEPTION 'period of % is locked', NEW.entry_date USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.number IS NULL OR NEW.sequence IS NULL OR NEW.fiscal_year_id IS NULL THEN
    RAISE EXCEPTION 'a posted entry needs a number' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
