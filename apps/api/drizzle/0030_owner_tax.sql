ALTER TABLE "fiscal_years" ADD COLUMN "previous_is" numeric(18, 3);--> statement-breakpoint
-- IS instalments paid are posted to 4342 "Acomptes provisionnels": map the new role for every
-- existing company whose chart has that account and no mapping yet.
INSERT INTO "system_accounts" ("tenant_id", "role", "account_id")
SELECT a."tenant_id", 'IS_INSTALMENTS', a."id"
FROM "accounts" a
WHERE a."code" = '4342'
  AND NOT EXISTS (
    SELECT 1 FROM "system_accounts" s
    WHERE s."tenant_id" = a."tenant_id" AND s."role" = 'IS_INSTALMENTS'
  );
