-- Months are declared in order: once a month is locked (its TVA credit carried forward), no entry
-- may be posted into an earlier month, even one left open.
CREATE OR REPLACE FUNCTION ledger_check_post() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  p_status period_status;
  p_start date;
BEGIN
  IF NEW.status <> 'posted' THEN RETURN NEW; END IF;
  SELECT p.status, p.start_date INTO p_status, p_start FROM periods p
    WHERE p.tenant_id = NEW.tenant_id AND NEW.entry_date BETWEEN p.start_date AND p.end_date
    FOR SHARE;
  IF p_status IS NULL THEN
    RAISE EXCEPTION 'no fiscal period for %', NEW.entry_date USING ERRCODE = 'check_violation';
  ELSIF p_status = 'locked' THEN
    RAISE EXCEPTION 'period of % is locked', NEW.entry_date USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM periods l WHERE l.tenant_id = NEW.tenant_id
             AND l.start_date > p_start AND l.status = 'locked') THEN
    RAISE EXCEPTION 'a later period than % is locked', NEW.entry_date USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.number IS NULL OR NEW.sequence IS NULL OR NEW.fiscal_year_id IS NULL THEN
    RAISE EXCEPTION 'a posted entry needs a number' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
