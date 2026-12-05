# Implementation: Accounting MVP ("Compta-light")

Conventions: one step = one commit = one Claude Code loop. Every step ends green on `pnpm lint && pnpm typecheck && pnpm test`. Money is always `Money` (bigint millimes); never `number`. Test IDs refer to `test-spec.md`.

Layout:

```
apps/api        Fastify server (routes → use cases → repositories)
apps/web        React + Vite
packages/domain pure TS: Money, ledger rules, tax rules, TEIF mapping, Zod schemas
e2e             Playwright
```

---

## Phase 0: Foundation

### Step 1: Monorepo scaffold ✅

- Files: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.eslintrc.cjs`, `.prettierrc`, `.github/workflows/ci.yml`, empty `apps/api`, `apps/web`, `packages/domain`, `e2e`
- Change: pnpm workspaces; strict TS (`strict`, `noUncheckedIndexedAccess`); ESLint + Prettier; CI runs lint, typecheck and test on PRs; root scripts `dev`, `test`, `test:e2e`.
- Verify: `pnpm install && pnpm lint && pnpm typecheck` pass; CI green on an empty PR.
- Tests: T-001

### Step 2: `Money` value object ✅

- Files: `packages/domain/src/money.ts`, `money.test.ts`, `packages/domain/eslint-rules/no-number-money.js`
- Change: `Money` wraps `bigint` millimes; `fromString("1234.567")`, `toString()` (3 decimals), `add/sub/neg/isZero/compare`, `percentOf(rateBasisPoints)` with half-up rounding to the millime; formatting `1 234,567 DT`. Custom lint rule flags `number`-typed properties named `*amount*|*total*|*price*`.
- Verify: unit tests.
- Tests: U-002-01..09

### Step 3: Database + Drizzle + test harness ✅

- Files: `docker-compose.yml` (postgres:17), `apps/api/drizzle.config.ts`, `apps/api/src/db/schema/core.ts` (`tenants`, `users`, `memberships`, `sessions`), `apps/api/src/db/client.ts`, `apps/api/drizzle/0000_*.sql`, `apps/api/test/pg.ts` (Testcontainers helper: start PG, run migrations, return a client)
- Change: pg driver type parser returns `numeric` as string; two DB roles (`app_owner` runs migrations, `app_user` is used at runtime with no BYPASSRLS).
- Verify: `pnpm --filter api db:migrate` on docker; integration test connects and sees the tables.
- Tests: I-003-01, I-003-02

### Step 4: Fastify skeleton ✅

- Files: `apps/api/src/app.ts`, `server.ts`, `config.ts` (Zod-validated env), `plugins/errors.ts`, `routes/health.ts`
- Change: `buildApp()` factory (testable with `inject`); fastify-type-provider-zod; RFC 7807 error responses; pino logging with redaction of `password` and `cookie`; `GET /health` checks the DB.
- Verify: `inject` tests.
- Tests: I-004-01..03

### Step 5: Auth: sign-up, login, logout, sessions ✅

- Files: `packages/domain/src/schemas/auth.ts`, `apps/api/src/modules/auth/{routes,service,repo}.ts`
- Change: `POST /auth/signup` (company name, matricule fiscal, email, password) creates tenant + user + owner membership in one transaction; `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`. argon2id hashes; session row + httpOnly SameSite=Lax cookie; rate-limit login (@fastify/rate-limit).
- Verify: integration tests.
- Tests: U-005-01..03, I-005-01..07

### Step 6: Tenant context + RLS ✅

- Files: `apps/api/src/plugins/tenant.ts`, `apps/api/drizzle/0001_rls.sql`, `apps/api/src/db/withTenant.ts`
- Change: an `onRequest` hook resolves session → tenant; `withTenant(tenantId, fn)` opens a transaction and runs `set_config('app.tenant_id', $1, true)`; RLS `ENABLE` + `FORCE` on every tenant table with policy `tenant_id = current_setting('app.tenant_id')::uuid`. Convention: every new tenant table in later steps adds its policy in the same migration.
- Verify: cross-tenant test suite.
- Tests: I-006-01..04

### Step 7: Web skeleton ✅

- Files: `apps/web` (Vite React TS), `src/api/client.ts`, `src/routes/*` (TanStack Router or React Router), `src/pages/{Login,Signup,Dashboard}.tsx`, `vitest.config.ts`, `src/test/setup.ts`
- Change: API client with cookie credentials and typed responses from the shared Zod schemas; auth guard; French UI strings in `src/i18n/fr.ts`; layout shell (sidebar: Écritures, Plan comptable, Imports, Rapports, TVA, Paramètres).
- Verify: Vitest + RTL tests; manual run.
- Tests: W-007-01..03

### Step 8: Playwright harness ✅

- Files: `e2e/playwright.config.ts`, `e2e/fixtures/tenant.ts`, `apps/api/src/routes/testSupport.ts` (enabled only when `NODE_ENV=test`), `e2e/tests/auth.spec.ts`
- Change: `webServer` starts api + web against a docker PG; a fixture creates a fresh tenant per test through `POST /__test/tenants`; CI job for E2E with trace on failure.
- Verify: `pnpm test:e2e` green locally and in CI; the test route returns 404 when `NODE_ENV=production`.
- Tests: E-008-01, I-008-01

---

## Phase 1: Chart of accounts and periods

### Step 9: Account rules (domain) ✅

- Files: `packages/domain/src/accounts.ts` (+ test)
- Change: `AccountCode` (digits only, 2–10 chars, class = first digit 1–7); `parentOf(code)`; `normalBalance(class)`; `isPostable` (leaf accounts only).
- Tests: U-009-01..06

### Step 10: Accounts table + SCE seed + system mapping ✅

- Files: `apps/api/src/db/schema/accounts.ts`, `drizzle/0002_accounts.sql` (+RLS), `apps/api/src/seed/sce-chart.csv`, `seed/seedTenantChart.ts`, `db/schema/systemAccounts.ts`
- Change: `accounts(id, tenant_id, code, label, parent_id, is_postable, archived_at)`, unique (tenant_id, code); seeded at sign-up from the CSV (source: open question 2); `system_accounts(tenant_id, role, account_id)` with roles `CLIENTS, SUPPLIERS, TVA_COLLECTED, TVA_DEDUCTIBLE, RS_PAYABLE, RS_RECEIVABLE, BANK_DEFAULT, STAMP_DUTY, ROUNDING`.
- Verify: sign-up then count accounts; mapping complete.
- Tests: I-010-01..04

### Step 11: Accounts API + UI ✅

- Files: `modules/accounts/*`, `apps/web/src/pages/ChartOfAccounts.tsx`
- Change: `GET /accounts` (tree, search), `POST /accounts` (sub-account under an existing parent), `PATCH /accounts/:id` (label, archive if unused), `GET/PUT /settings/system-accounts`; tree view with search and add-sub-account dialog.
- Tests: I-011-01..05, W-011-01..02

### Step 12: Fiscal years and periods ✅

- Files: `packages/domain/src/periods.ts`, `db/schema/periods.ts`, `drizzle/0003_periods.sql`, `modules/periods/*`, `apps/web/src/pages/Settings/FiscalYears.tsx`
- Change: `POST /fiscal-years {year}` creates the FY + 12 monthly periods (`open`); no overlapping years; `findPeriod(date)`.
- Tests: U-012-01..03, I-012-01..03

---

## Phase 2: Journals and entries

### Step 13: Entry rules (domain) ✅

- Files: `packages/domain/src/entries.ts` (+ test)
- Change: `validateEntry(draft, ctx)` returns errors: ≥ 2 lines; each line has exactly one of debit/credit > 0; Σdebit = Σcredit; date in an open period; accounts postable and not archived; label required. `reverse(entry)` swaps the sides.
- Tests: U-013-01..10

### Step 14: Ledger tables + DB invariants ✅

- Files: `db/schema/ledger.ts`, `drizzle/0004_ledger.sql`, `drizzle/0005_ledger_triggers.sql`
- Change: `journals(code, label, type)` seeded with VT/AC/BQ/CA/OD; `journal_entries(id, tenant_id, journal_id, fiscal_year_id, number, entry_date, label, status draft|posted, reverses_entry_id, source_type, source_ref, posted_at, posted_by)`; `entry_lines(id, entry_id, account_id, debit numeric(18,3), credit numeric(18,3), label, partner_id, tax_code, tax_base numeric(18,3))`; CHECK one side > 0; deferred constraint trigger: balanced on post; trigger: block UPDATE/DELETE when posted; trigger: block post into a locked period; numbering via `journal_sequences` row lock on post (gap-free); RLS policies.
- Verify: integration tests that hit the DB directly, bypassing the app.
- Tests: I-014-01..07

### Step 15: Entries API ✅

- Files: `modules/entries/{routes,service,repo}.ts`
- Change: `POST /entries` (draft), `PUT /entries/:id` (draft only), `DELETE /entries/:id` (draft only), `POST /entries/:id/post`, `POST /entries/:id/reverse {date}` (creates a posted reversal), `GET /entries` (filters: journal, period, account, status, text). The service runs domain validation first, so the DB triggers are only a backstop.
- Tests: I-015-01..08

### Step 16: Entry form + list UI ✅

- Files: `apps/web/src/pages/Entries/{List,Form}.tsx`, `components/AccountPicker.tsx`, `components/MoneyInput.tsx`
- Change: grid of lines with an account autocomplete; live totals and imbalance indicator; Save draft / Post; keyboard-friendly; list with filters and status badges; Reverse button on posted entries.
- Tests: W-016-01..04, E-016-01

---

## Phase 3: Reports

### Step 17: Ledger queries ✅

- Files: `modules/reports/queries.ts`
- Change: `trialBalance(from, to)`: opening balance (before `from`), movements, closing, per account, with class subtotals; `generalLedger(account, from, to)`: lines with running balance; `journalListing(journal, from, to)`. Posted entries only.
- Tests: I-017-01..04

### Step 18: Reports API + UI + CSV ✅

- Files: `modules/reports/routes.ts`, `apps/web/src/pages/Reports/*`, `packages/domain/src/csv.ts`
- Change: endpoints for the 3 reports + `?format=csv` (`;` separator, `,` decimals, UTF-8 BOM for Excel FR); UI tables with period pickers and drill-down from balance to grand livre to entry.
- Tests: U-018-01, I-018-01..02, W-018-01

### Step 19: PDF export ✅

- Files: `apps/api/src/pdf/{layout,trialBalance,generalLedger}.ts`
- Change: pdfmake documents with company header (name, matricule fiscal), period, page numbers, totals; `?format=pdf`.
- Tests: I-019-01..02

---

## Phase 4: Tax rules and quick entry

### Step 20: Tax rates as data ✅

- Files: `packages/domain/src/tax.ts` (+ test), `db/schema/tax.ts`, `drizzle/0006_tax.sql`, `seed/tax-rates.ts`
- Change: global table `tax_rates(code, kind TVA|RS, rate_bp, label, valid_from, valid_to)`, seeded with TVA19/TVA13/TVA7/TVA0/EXO + the RS rates from open question 3; `rateFor(code, date)`; `computeTvaLine(base, rate)` rounding to the millime.
- Tests: U-020-01..05, I-020-01

### Step 21: Partners (clients / suppliers) ✅

- Files: `db/schema/partners.ts`, `drizzle/0007_partners.sql`, `modules/partners/*`, `apps/web/src/pages/Partners.tsx`, `packages/domain/src/matriculeFiscal.ts`
- Change: `partners(id, tenant_id, kind client|supplier|both, name, matricule_fiscal, address)`; matricule fiscal format validation + normalisation; unique per tenant; CRUD + search.
- Tests: U-021-01..03, I-021-01..02

### Step 22: Quick entry: Vente / Achat templates ✅

- Files: `packages/domain/src/templates.ts` (+ test), `modules/entries/templates.ts`, `apps/web/src/pages/Entries/QuickEntry.tsx`
- Change: input = partner, date, ref, lines `{revenue|expense account, HT, tax code}`, optional timbre, optional RS code → domain builds a balanced draft: client/supplier TTC; revenue/expense per line; TVA lines per rate with `tax_code` + `tax_base`; stamp line; RS line. Rounding difference (≤ 0.005 per rate) goes to the ROUNDING account, otherwise the entry is rejected. Preview before saving.
- Verify: golden test with the i20 invoice (19 % lines + 0 % débours + 1 TND timbre).
- Tests: U-022-01..07, W-022-01, E-022-01

---

## Phase 5: TEIF inbound import

### Step 23: TEIF parser ✅

- Files: `packages/domain/src/teif/{parse,types}.ts`, `packages/domain/test/fixtures/teif/*.xml`
- Change: `parseTeif(xml) → SupplierInvoice {version, supplier {name, matriculeFiscal}, buyer {matriculeFiscal}, number, date, lines[{label, ht, taxCode}], taxes[{code, base, amount}], stamp, totalTtc, ttnRef?}` using fast-xml-parser; supported versions whitelisted; field mapping from the real fixtures (open question 4). Signature is **not** verified in MVP; we keep the file.
- Tests: U-023-01..06

### Step 24: TEIF → purchase entry ✅

- Files: `packages/domain/src/teif/toPurchase.ts` (+ test), `db/schema/imports.ts`, `drizzle/0008_imports.sql`
- Change: build a QuickEntry Achat input from `SupplierInvoice` (default expense account per supplier, editable); check that the buyer matricule equals the tenant's; `imports(id, tenant_id, kind teif|bank, file_hash, original_name, stored_path, status, entry_id)`; duplicate detection by (supplier MF, invoice number) and by file hash.
- Tests: U-024-01..05, I-024-01..02

### Step 25: TEIF upload API + UI ✅

- Files: `modules/imports/teif.routes.ts`, `apps/web/src/pages/Imports/Teif.tsx`
- Change: multipart upload (@fastify/multipart, max 2 MB, `.xml` only) → parse → preview response; `POST /imports/:id/confirm` with chosen accounts → creates the draft entry with `source_type=teif`; unknown supplier → create partner on confirm; UI drag-and-drop, preview table, confirm.
- Tests: I-025-01..04, E-025-01

---

## Phase 6: Bank CSV import

### Step 26: Bank statement parsing ✅

- Files: `packages/domain/src/bank/{csv,presets}.ts` (+ test), `db/schema/bank.ts`, `drizzle/0009_bank.sql`
- Change: generic CSV parser with mapping (date column + format, label, debit/credit or signed amount, decimal separator); `BIAT` preset (from the open question 5 sample); `bank_lines(id, tenant_id, bank_account_id, date, label, amount, import_id, status unmatched|matched|ignored, entry_id)`; dedupe by (date, amount, label, running index).
- Tests: U-026-01..05, I-026-01

### Step 27: Matching + bank entries ✅

- Files: `modules/bank/{match,routes}.ts`, `apps/web/src/pages/Bank/Reconcile.tsx`
- Change: suggestions = open client/supplier items (unlettered) with equal amount within ±10 days, ranked by date distance + partner name in the label; actions: accept match (posted BQ entry bank ↔ 411/401 + simple lettering link), assign to an account (fees, etc.), ignore; screen with unmatched lines on the left and suggestions on the right.
- Tests: U-027-01..04, I-027-01..03, E-027-01

---

## Phase 7: Monthly tax summary and close

### Step 28: TVA / RS summary computation ✅

- Files: `packages/domain/src/taxSummary.ts` (+ test), `modules/tax/summary.ts`
- Change: for a month, from posted lines with `tax_code`: collected TVA per rate (base, tax), deductible TVA per rate, previous carried-forward credit (from the last locked month's summary), `net = collected − deductible − credit` → `due` or `newCredit`; RS withheld per rate with partner list; stamp duty collected. Stored as a snapshot when the period is locked.
- Tests: U-028-01..06, I-028-01

### Step 29: Tax summary UI + PDF + period lock ✅

- Files: `modules/tax/routes.ts`, `modules/periods/lock.ts`, `apps/web/src/pages/Tax/Monthly.tsx`, `pdf/taxSummary.ts`
- Change: `GET /tax/summary?month=`; `POST /periods/:id/lock` (owner or accountant; requires no drafts in the period; stores the snapshot); `POST /periods/:id/unlock` (owner only, reason required, audited); UI with a "Prêt à déclarer" panel and copyable figures; PDF.
- Tests: I-029-01..05, W-029-01, E-029-01

---

## Phase 8: Collaboration and polish

### Step 30: Accountant invitation + roles ✅

- Files: `modules/members/*`, `apps/web/src/pages/Settings/Members.tsx`, `db/schema/invitations.ts`, `drizzle/0010_invitations.sql`
- Change: owner creates an invite (email, role) → one-time token link (MVP: link shown to copy, no email sending); accept flow creates the user or attaches an existing one; role checks via a `requireRole` preHandler (members/unlock = owner only).
- Tests: I-030-01..05, E-030-01

### Step 31: Audit log ✅

- Files: `db/schema/audit.ts`, `drizzle/0011_audit.sql`, `apps/api/src/audit.ts`, `apps/web/src/pages/Settings/Audit.tsx`
- Change: append-only `audit_events(tenant_id, actor, action, target, data jsonb, at)`, recorded for post, reverse, import confirm, lock, unlock, member changes; read-only list.
- Tests: I-031-01..02

### Step 32: Month-end E2E + golden dataset ✅

- Files: `e2e/tests/month-end.spec.ts`, `e2e/fixtures/titancore-month/*` (anonymised TEIF + CSV)
- Change: full scenario: sign up → FY → 2 sales via quick entry → TEIF purchase import → bank import + match → trial balance check → TVA summary matches the expected figures → lock → posting into the locked month fails.
- Tests: E-032-01
