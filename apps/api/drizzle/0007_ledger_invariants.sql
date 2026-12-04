-- Row-level security on every ledger table.
ALTER TABLE journals ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON journals TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON journal_entries TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
ALTER TABLE entry_lines ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON entry_lines TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint
ALTER TABLE journal_sequences ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON journal_sequences TO app_user
  USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id());
--> statement-breakpoint

-- A line is a debit or a credit, never both, never zero, never negative.
ALTER TABLE entry_lines ADD CONSTRAINT entry_lines_one_side
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0));
--> statement-breakpoint

-- Posted entries and their lines can't change; drafts can.
CREATE FUNCTION ledger_block_posted_entry_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'posted' THEN
    RAISE EXCEPTION 'posted entry % cannot be changed or deleted; reverse it instead', OLD.number
      USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_block_posted_entry_change();
--> statement-breakpoint
CREATE FUNCTION ledger_block_posted_line_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  entry_status entry_status;
BEGIN
  SELECT status INTO entry_status FROM journal_entries
    WHERE id = COALESCE(NEW.entry_id, OLD.entry_id);
  IF entry_status = 'posted' THEN
    RAISE EXCEPTION 'lines of a posted entry cannot be changed' USING ERRCODE = 'check_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER entry_lines_immutable BEFORE INSERT OR UPDATE OR DELETE ON entry_lines
  FOR EACH ROW EXECUTE FUNCTION ledger_block_posted_line_change();
--> statement-breakpoint

-- Posting: only into an open period, with a number, and (checked at commit) balanced with 2+ lines.
CREATE FUNCTION ledger_check_post() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  period_status period_status;
BEGIN
  IF NEW.status <> 'posted' THEN RETURN NEW; END IF;
  SELECT p.status INTO period_status FROM periods p
    WHERE p.tenant_id = NEW.tenant_id AND NEW.entry_date BETWEEN p.start_date AND p.end_date;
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
--> statement-breakpoint
CREATE TRIGGER journal_entries_post_check BEFORE INSERT OR UPDATE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_check_post();
--> statement-breakpoint
CREATE FUNCTION ledger_check_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  total_debit numeric;
  total_credit numeric;
  line_count integer;
BEGIN
  IF NEW.status <> 'posted' THEN RETURN NULL; END IF;
  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0), COUNT(*)
    INTO total_debit, total_credit, line_count
    FROM entry_lines WHERE entry_id = NEW.id;
  IF line_count < 2 THEN
    RAISE EXCEPTION 'entry % has fewer than 2 lines', NEW.number USING ERRCODE = 'check_violation';
  END IF;
  IF total_debit <> total_credit THEN
    RAISE EXCEPTION 'entry % is not balanced (debit %, credit %)', NEW.number, total_debit, total_credit
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_entries_balanced AFTER INSERT OR UPDATE ON journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION ledger_check_balance();
--> statement-breakpoint

-- Lines only on postable accounts of the same company.
CREATE FUNCTION ledger_check_line_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM accounts a WHERE a.id = NEW.account_id AND a.tenant_id = NEW.tenant_id AND a.is_postable
  ) THEN
    RAISE EXCEPTION 'entry lines need a postable account of the same company' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER entry_lines_account_check BEFORE INSERT OR UPDATE ON entry_lines
  FOR EACH ROW EXECUTE FUNCTION ledger_check_line_account();
