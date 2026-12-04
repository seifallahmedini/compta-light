# Plan: Accounting MVP for Tunisian SMEs ("Compta-light")

_Source brief: `docs/brainstorm/2026-12-04-accountant-mvp.md` · Date: 2026-12-04_

## Goal

Ship a multi-company web app where a Tunisian SME owner and their external accountant can:

1. keep double-entry books on the SCE chart of accounts,
2. get entries in quickly (manual quick-entry, supplier TEIF XML import, bank CSV import),
3. read the grand livre and the balance,
4. produce the **monthly TVA / retenue à la source summary** and lock the month.

Customer #1 is TitanCore SUARL's own books (dogfooding).

## Chosen approach

**Option A: ledger core + monthly tax prep.** The ledger is the product's moat. It doesn't depend on TTN homologation, and importing inbound TEIF gives an immediate win. Outbound e-invoicing (Option B) can come later as a module.

## Scope

- **Foundation:** pnpm monorepo (`apps/api`, `apps/web`, `packages/domain`, `e2e`), Fastify API, PostgreSQL via Drizzle, React/Vite front end, CI running lint, typecheck, Vitest and Playwright.
- **Accounts and tenancy:** sign-up creates a company (tenant) with an owner. Email/password sessions. Roles `owner` and `accountant`. Row-level security isolates tenants.
- **Chart of accounts:** SCE chart seeded per tenant (7 classes). Users can add sub-accounts. Per-tenant _system account mapping_ (clients, suppliers, TVA collectée, TVA déductible, retenues, bank, timbre).
- **Fiscal years and periods:** a fiscal year generates 12 monthly periods. Periods are `open` or `locked`.
- **Journals and entries:** journals (VT, AC, BQ, CA, OD). Entries are draft → posted. Posted entries are immutable, and corrections go through reversal. Numbering is sequential per journal per fiscal year. Balance and immutability are enforced in the database.
- **Tax rules as dated data:** TVA rates (19/13/7/0/exempt) and RS rates with `valid_from`/`valid_to`. Entry lines can carry tax metadata (tax code + base).
- **Quick entry:** "Vente" and "Achat" templates that split HT / TVA per rate / timbre / TTC into a balanced entry.
- **TEIF inbound import:** upload a supplier's TEIF XML → preview → creates a draft purchase entry. Supplier matched or created by matricule fiscal. Duplicates detected.
- **Bank CSV import:** column mapping (one preset for BIAT), stored statement lines, match suggestions against open client/supplier items, posting into BQ.
- **Reports:** grand livre, balance (by period range), journal listing. CSV and PDF export.
- **Monthly tax summary:** TVA collectée by rate, TVA déductible by rate, carried-forward credit, net due. RS withheld list. PDF export. "Lock period" action.
- **Collaboration:** owner invites an accountant by email link. Audit log of posts, reversals, locks and imports.
- **UI:** French only.

## Out of scope (MVP)

- Outbound e-invoicing (TEIF generation, signing, TTN submission).
- Sales invoice documents / PDF invoicing (use TitanCoreHub or another tool; record sales via quick entry).
- États financiers (bilan, état de résultat, flux), year-end closing and carry-forward (à-nouveaux) automation.
- Arabic / RTL, multi-currency, inventory, payroll, fixed-asset depreciation.
- Direct filing to the tax portal (we produce a summary to type in).
- Billing and subscriptions for the SaaS itself.
- Bank APIs (CSV only).

## Decisions

| #   | Decision                                                                                                                                                            | Why                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| D1  | TypeScript end to end: Fastify + Drizzle + PostgreSQL, React/Vite, Vitest, Playwright                                                                               | User choice (2026-12-04)                             |
| D2  | Money = integer **millimes as `bigint`** in TS, `numeric(18,3)` in Postgres, converted only at the repository boundary                                              | Floats can't represent TND; one rule everywhere      |
| D3  | `packages/domain` is pure (no I/O); API use cases call domain + repositories; routes are thin                                                                       | Clean Architecture carried over from TitanCoreHub    |
| D4  | Zod schemas in `packages/domain`, shared by API (fastify-type-provider-zod) and web                                                                                 | One source of truth for validation and types         |
| D5  | Tenant isolation = `tenant_id` + Postgres RLS. Each request runs in a transaction with `set_config('app.tenant_id', …, true)`. The app connects as a non-owner role | Defence in depth; a query bug can't leak data        |
| D6  | Ledger invariants in the DB: a deferred constraint trigger checks Σdebit = Σcredit per entry on post; a trigger rejects UPDATE/DELETE of posted entries and lines   | Accounting correctness can't depend only on app code |
| D7  | Corrections only by **reversal entries** (linked `reverses_entry_id`)                                                                                               | Audit trail; standard practice                       |
| D8  | Tax rates and RS rates are seeded **data** with validity dates, not constants                                                                                       | Rates changed in 2026 and will change again          |
| D9  | TVA summary reads **tax metadata on entry lines** (tax code + base), not account balances alone                                                                     | Gives the per-rate split the return needs            |
| D10 | Auth: email + password (argon2id), server-side sessions in Postgres, httpOnly cookie                                                                                | Simple, no third party; enough for MVP               |
| D11 | PDF via pdfmake (server side)                                                                                                                                       | No headless browser in prod                          |
| D12 | Migrations: drizzle-kit for tables + hand-written SQL migrations for triggers and RLS                                                                               | Drizzle can't express all of D5/D6                   |
| D13 | Tests: Vitest for domain, API (Fastify `inject` + Testcontainers Postgres) and web (RTL); Playwright for E2E against a seeded stack                                 | One runner + real DB for ledger tests                |
| D14 | Primary user = SME owner; the external accountant is invited with role `accountant` (same rights except billing/membership)                                         | Working assumption, see open question 1              |

## Risks and mitigations

| Risk                                               | Mitigation                                                                                                                          |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Wrong tax numbers hurt customers                   | Golden-file tests from real cases (i20 mixed-rate invoice, a TitanCore month); accountant review before go-live; visible disclaimer |
| Float money bugs                                   | `Money` type, ESLint rule banning `number` in money fields, the pg driver returns `numeric` as string, property tests               |
| Tenant data leak                                   | RLS + a dedicated test suite that tries cross-tenant reads/writes                                                                   |
| TEIF version drift (1.8.8 / 1.8.9 / 2.0)           | Parser keyed by version with fixtures; unknown versions are rejected with a clear message                                           |
| SCE chart content accuracy                         | Seed from a vetted source (open question 2); tenants can add accounts; system accounts are mappable                                 |
| Scope creep (états financiers, outbound e-invoice) | Explicitly out of scope; logged as follow-ups                                                                                       |
| Flaky E2E                                          | Each Playwright test gets a fresh tenant via a test-only seed endpoint (disabled in prod)                                           |

## Open questions

1. **Main user:** confirm owner-first with the accountant invited (D14). If accountants are primary, we'd add a multi-client dashboard early.
2. **SCE chart source:** _in progress._ A draft from the NC 01 nomenclature (601 accounts) is in `apps/api/src/seed/sce-chart.draft.csv`, with proposed system accounts (TVA collectée 436711, TVA déductible 43666, RS opérées 432, RS subies 4341, timbre facturé 437, arrondis 657). It is waiting for the accountant's review in the shared sheet.
3. **RS rates:** which retenue rates and thresholds should the MVP support (e.g. fees, purchases ≥ threshold, rents)? Please confirm with your accountant. They will be seeded as data.
4. **TEIF samples:** can you export 3–5 real supplier TEIF XML files from El Fatoora (anonymised if needed) to use as parser fixtures?
5. **Bank CSV:** can you share a sample BIAT statement export (anonymised)?
6. **Fiscal year:** calendar year only for MVP?
7. **Hosting** for the first deploy (Tunisian cloud vs EU): this affects nothing in the build steps, only the deploy step after the MVP.
