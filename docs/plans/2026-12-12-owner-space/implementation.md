# Implementation: owner space, first slice

Branch `feature/owner-space` (stacked on `feature/unslop-ui`). One commit per step: `owner-space: step N - <title>`. Tests first for each step (IDs in `test-spec.md`). UI steps load `frontend-design` and `design:ux-copy` and read `docs/design.md` first.

## Step 1: Year-end tax rules and instalment deadlines

- [x] Files: `packages/domain/src/yearEndTax.ts` (new, rules only), `packages/domain/src/deadlines.ts`, `packages/domain/src/index.ts`.
- Change: dated rule rows `YEAR_END_RULES` (IS rate, minimum tax rate and floor, CSS rate and floor, instalment share) with `source` and `validFrom`; `yearEndRule(code, date)`. Deadline code `IS_INSTALMENT` on 28 June, 28 September, 28 December, shown only when `DeadlineProfile.instalmentsDue` is true (new flag, default false).
- Verify: domain tests.
- Tests: U-601, U-602, U-603.

## Step 2: Year-end forecast calculation

- [x] Files: `packages/domain/src/yearEndTax.ts`, `packages/domain/src/schemas/yearEnd.ts` (new).
- Change: pure `forecastYearEnd(input)`; input = fiscal year dates, today, turnover HT and TTC to date, revenue and expenses to date, RS suffered, instalments paid, last year's IS (nullable), TVA to pay this month, `project` flag. Output (Zod schema `YearEndForecastSchema`): projected figures, IS, minimum tax, tax due (higher one, with which applied), CSS, credits, balance for 25 March (negative = surplus), instalments (date, amount, paid/due), `toSetAside` with its parts, `projected: boolean` and `projectionNote` when under 30 days. All `Money`.
- Verify: worked examples in tests.
- Tests: U-604 … U-612.

## Step 3: IS instalments account and last year's IS

- [x] Files: `packages/domain/src/systemAccounts.ts`, `apps/api/drizzle/0030_owner_tax.sql`, `apps/api/src/db/schema/*` (fiscal_years), chart seed for new companies, `apps/api/src/modules/periods/fiscalYears.ts`.
- Change: role `IS_INSTALMENTS`; migration adds account 4342 "Acomptes provisionnels" where missing and maps the role for every company; `fiscal_years.previous_is` (bigint millimes, nullable). `PUT /fiscal-years/:id/previous-is` (owner or accountant) with audit `fiscal_year.previous_is_set`.
- Verify: api tests.
- Tests: I-601, I-602, I-603.

## Step 4: Forecast endpoint

- [x] Files: `apps/api/src/modules/owner/forecast.ts` (new), `apps/api/src/modules/owner/routes.ts` (new), `apps/api/src/app.ts`.
- Change: `GET /owner/forecast?project=true|false` (`?today` only in tests) reads the open fiscal year, sums classes 6 and 7 and the TVA-collected base from the ledger via `trialBalance`, RS_RECEIVABLE debits and IS_INSTALMENTS debits for the year, TVA to pay from `monthTaxSummary`, and returns `forecastYearEnd`. 409 `NO_FISCAL_YEAR` without an open year.
- Verify: api tests on a seeded year.
- Tests: I-604, I-605, I-606.

## Step 5: Documents table and upload

- [x] Files: `apps/api/drizzle/0031_documents.sql`, `apps/api/src/db/schema/documents.ts` (new), `packages/domain/src/schemas/documents.ts` (new), `apps/api/src/modules/documents/{repo,routes}.ts` (new), `apps/api/src/audit.ts`.
- Change: table `documents` (id, tenant_id, kind `receipt|teif_purchase|teif_sale`, status `inbox|linked|discarded`, original_name, mime, size, file_hash, content bytea, import_id, entry_id, bank_line_id, suggestions jsonb, created_by, created_at) with `tenant_isolation` RLS and a check that entry_id and bank_line_id are not both set. `POST /documents` (multipart, 10 MB, PDF/JPEG/PNG/XML by content sniffing, duplicate hash → 409 `DOCUMENT_DUPLICATE` with the existing id), `GET /documents?status=`, `GET /documents/:id/file`, `POST /documents/:id/discard`. Audit `document.uploaded`, `document.discarded`.
- Verify: api tests including RLS between two tenants.
- Tests: I-610 … I-617.

## Step 6: Suggestions from PDF text

- [x] Files: `packages/domain/src/documents/suggest.ts` (new), `apps/api/src/modules/documents/routes.ts`.
- Change: `suggestFromText(text, companyMf)` returns date, partner MF (not the company's own), total TTC, HT and TVA when found, each with the matched text; handles "1.234,500", "1 234,500", "1234.500", dates dd/mm/yyyy. Upload stores suggestions for PDFs with text; none for photos.
- Verify: domain tests on synthetic texts.
- Tests: U-620 … U-625, I-618.

## Step 7: Sales El Fatoora import

- [x] Files: `packages/domain/src/teif/toSale.ts` (new), `packages/domain/src/teif/index.ts`, `apps/api/src/modules/imports/teif.ts`.
- Change: `teifToSale` mirrors `teifToPurchase` with the company as seller (client = buyer, DEFAULT_REVENUE or the client's default account, RS suffered when the invoice shows one). `previewTeif` picks sale or purchase from which party is the company; refuses when neither is. Duplicate check by own MF + number for sales.
- Verify: domain and api tests with synthetic TEIF fixtures.
- Tests: U-630 … U-634, I-620, I-621.

## Step 8: Confirm or link a document

- [x] Files: `apps/api/src/modules/documents/routes.ts`, `apps/api/src/modules/documents/confirm.ts` (new).
- Change: `POST /documents/:id/confirm` takes a quick-entry input (or, for TEIF, the existing confirm choices), posts or saves the draft through the same services, links the document; `POST /documents/:id/link` with `entryId` or `bankLineId`. A TEIF document dropped in Documents goes through `previewTeif` on upload and stores its `import_id`. Audit `document.linked`.
- Verify: api tests.
- Tests: I-622 … I-627.

## Step 9: Missing documents

- [x] Files: `apps/api/src/modules/documents/missing.ts` (new), routes.
- Change: `GET /documents/missing?year=` lists posted purchase entries (journal AC, not reversed) and bank debit lines of the year with no linked document; a bank line matched to an entry that has a document counts as justified. Count also exposed to the dashboard to-do as a new item `MISSING_DOCUMENTS` (owner only).
- Verify: api and domain tests.
- Tests: I-628, I-629, U-640.

## Step 10: Owner navigation

- [x] Files: `apps/web/src/layout/Shell.tsx`, `apps/web/src/layout/nav.ts` (new, the two nav sets), `apps/web/src/layout/UserMenu.tsx`, `apps/web/src/AppRoutes.tsx`, `apps/web/src/i18n/fr.ts`.
- Change: `OWNER_NAV` (Accueil, Documents, Impôts, Mon comptable) for owners, `ACCOUNTANT_NAV` as today; "Vue comptable"/"Vue gérant" switch in the user menu stored in `localStorage`; routes `/gerant/documents`, `/gerant/impots`, `/gerant/comptable` (placeholders until their steps); command palette lists both.
- Verify: web tests.
- Tests: W-601 … W-604.

## Step 11: Documents page

- [x] Files: `apps/web/src/pages/owner/DocumentsPage.tsx`, `ConfirmDocumentSheet.tsx`, `MissingList.tsx`, `queries.ts` (new), `apps/web/src/styles/global.css`.
- Change: drop zone and "Ajouter" button (`accept` PDF, images, XML; `capture="environment"` on phones); inbox list with preview (image or PDF in an iframe, TEIF through `InvoiceDocument`); confirm sheet in plain words pre-filled from suggestions or TEIF; "Joindre à une écriture"; discard with undo toast; "Justificatifs manquants" tab.
- Verify: web tests, screenshots light/dark/mobile.
- Tests: W-610 … W-617.

## Step 12: Impôts page

- [x] Files: `apps/web/src/pages/owner/TaxForecastPage.tsx` (new), `PreviousIsDialog.tsx` (new), styles.
- Change: headline "À mettre de côté" with its parts; IS vs minimum tax with which applies; credits; balance for 25 March; instalment timeline with paid/due; "Sans projection" switch; rule table with sources and dates; "Estimation à vérifier avec votre comptable"; first-year prompt for last year's IS.
- Verify: web tests, screenshots.
- Tests: W-620 … W-625.

## Step 13: Accountant page and year pack

- [x] Files: `apps/api/src/modules/owner/pack.ts` (new), routes, `apps/api/package.json` (`fflate`), `apps/web/src/pages/owner/AccountantPage.tsx` (new).
- Change: `GET /owner/pack?year=` builds the zip (documents named `AAAA-MM-JJ_partenaire_montant.ext`, CSV reports, `lisez-moi.txt`), 413 `PACK_TOO_LARGE` above 200 MB, audit `pack.downloaded`. Page shows the accountant (member or linked firm) or the invite form, the pack button with size and document count, and the missing count.
- Verify: api tests (unzip and check entries), web tests.
- Tests: I-630 … I-633, W-630 … W-632.

## Step 14: End-to-end, screenshots and docs

- [x] Files: `e2e/tests/owner.spec.ts` (new), `e2e/tests/screenshots.spec.ts`, `e2e/fixtures/*`, `docs/design.md`, `docs/ship/owner-space.md`.
- Change: owner flow end to end; screenshots of the three pages in light, dark and mobile; design.md section "Owner space"; ship status file.
- Verify: full suite, lint, typecheck.
- Tests: E-601, E-602, E-603.
