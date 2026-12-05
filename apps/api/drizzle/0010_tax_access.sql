-- Tax rates are shared reference data: companies read them, only migrations and seeds write them.
REVOKE INSERT, UPDATE, DELETE ON tax_rates FROM app_user;
--> statement-breakpoint
ALTER TABLE tax_rates ADD CONSTRAINT tax_rates_kind CHECK (kind IN ('TVA', 'RS'));
--> statement-breakpoint
ALTER TABLE tax_rates ADD CONSTRAINT tax_rates_base CHECK (base IN ('HT', 'TTC'));
--> statement-breakpoint
ALTER TABLE tax_rates ADD CONSTRAINT tax_rates_rate CHECK (rate_bp BETWEEN 0 AND 10000);
--> statement-breakpoint
ALTER TABLE tax_rates ADD CONSTRAINT tax_rates_window CHECK (valid_to IS NULL OR valid_to >= valid_from);
