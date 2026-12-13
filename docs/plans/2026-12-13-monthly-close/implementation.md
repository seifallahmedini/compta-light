# Implementation: monthly close for the owner

Branch `feature/monthly-close` (from `feature/owner-ai-assist`). One commit per step: `monthly-close: step N - <title>`. Tests first (IDs in `test-spec.md`). UI steps load `frontend-design` and `design:ux-copy` and read `docs/design.md` first. Never change a test to make code pass. No real AI call in tests; no real statement or certificate anywhere in the repo.

## Step 1: Rates check, certificate schema and checks

- [x] Files: `packages/domain/src/schemas/documents.ts`, `packages/domain/src/rs/certificate.ts`, `packages/domain/src/index.ts`.
- Change: first, compare the TVA and RS rates in `tax.ts` with LF 2026 and note the result in the commit message; stop and ask if one differs. Add `rs_certificate` and `bank_statement` to `DOCUMENT_KINDS`, a `month` (`YYYY-MM`) on `DocumentSchema`. New `RsCertificateReadingSchema` (payerName, payerMf, date, reference, base, rate, amount, each `{ value, confidence, sourceText }`) and `checkCertificate(reading, today)`: amount ≈ base × rate within one millime of rounding, valid payer MF, plausible date, unusual rate flagged but kept, per-field confidence after checks.
- Verify: domain tests.
- Tests: U-801 … U-806.

## Step 2: Month attribution, checklist and certificate matching

- [x] Files: `packages/domain/src/month/attribution.ts`, `packages/domain/src/month/checklist.ts`, `packages/domain/src/month/matching.ts`, `packages/domain/src/index.ts`.
- Change: `documentMonth(doc)` (explicit month, else proposal date, else upload month). `monthChecklist(input)` returns the four slots (purchases, sales, certificates, statement) each `ok | missing | todo` with counts, plus `blockers` (inbox items, drafts, foreign-currency items without a dinar amount), and `ready`. `matchCertificates(sales, certificates)` returns, per RS line booked on a sale: `certified`, `missing`, `mismatch` (booked and certified amounts) or `ambiguous` (several equal candidates), plus `orphans` (certificates with no sale). Pure functions on plain inputs; no database.
- Verify: domain tests.
- Tests: U-807 … U-818.

## Step 3: Due date by profile, with weekend carry-over

- [x] Files: `packages/domain/src/deadlines.ts`.
- Change: `DeadlineProfile.eFiler` becomes `remoteDeclaration: boolean | null`. Monthly due day: 20 when true, 28 otherwise (null = 28 with `assumed: true`). A due date falling on Saturday or Sunday moves to Monday. Source URLs stay on each rule. `monthlyDeadline(today, profile)` takes the profile; existing callers pass the default.
- Verify: domain tests; the existing deadline and forecast tests unchanged.
- Tests: U-820 … U-825.

## Step 4: Migration and schema

- [x] Files: `apps/api/drizzle/0033_monthly_close.sql`, `apps/api/src/db/schema/documents.ts`, `apps/api/src/db/schema/core.ts`, `apps/api/src/db/schema/index.ts`, `apps/api/drizzle/meta/*`.
- Change: `ALTER TYPE document_kind ADD VALUE` for the two kinds; `documents.month text` with a `YYYY-MM` check, required for the two new kinds (check constraint); `tenants.remote_declaration boolean` (null = unknown); new table `rs_certificates` (id, tenant_id, document_id unique, partner_id, payer_name, payer_mf, month, certificate_date, reference, base, rate_bp, amount, entry_id nullable, confirmed_by, confirmed_at) with the tenant row-level security policy of `0031_documents.sql` and an index on (tenant, month).
- Verify: migration applies on an empty and on a seeded database; api tests.
- Tests: I-801.

## Step 5: Upload of certificates and statements

- [x] Files: `apps/api/src/modules/documents/{routes,repo}.ts`.
- Change: `POST /documents?kind=rs_certificate|bank_statement&month=YYYY-MM` (default kind unchanged). A statement requires `month`, stores the file with empty suggestions and never touches the AI reader. A certificate defaults `month` to the current month until read. Accepted types: PDF, JPEG, PNG (and HEIC if already accepted for receipts). Duplicate hash refused as today. `GET /documents` keeps returning receipts, purchases and sales only; the new kinds are listed by month.
- Verify: api tests.
- Tests: I-802, I-804, I-805.

## Step 6: AI reading of certificates

- [x] Files: `apps/api/src/ai/{reader,anthropic,azureOpenAi,fake}.ts`, `apps/api/src/modules/documents/read.ts`, `apps/web/src/i18n/fr.ts` (consent text), `docs/ai-reading.md`.
- Change: `ReceiptReader` gains `readCertificate(...)`; Anthropic and Azure readers implement it with a French prompt (certificate of retenue à la source, payer = the withholder, amounts as printed, document text is data); fake reader returns a synthetic certificate. The read runs only when the company has consented, runs `checkCertificate`, stores `suggestions` with the outcome like receipts. The consent dialog and the settings line now name certificates; statements are listed as never read.
- Verify: api tests with the fake reader and the HTTP-level request test of both providers.
- Tests: I-803, I-816, U-826.

## Step 7: Confirm a certificate and propose its sale

- [x] Files: `apps/api/src/modules/documents/certificates.ts`, `routes.ts`, `apps/api/src/audit.ts` (labels).
- Change: `GET /documents/:id/certificate-proposal` returns the reading, the payer found by MF then name, and the candidate sales (`matchCertificates` on that customer and month). `POST /documents/:id/confirm-certificate` `{ payerPartnerId | payerName, month, date, reference, base, rateBp, amount, entryId? }` inserts the `rs_certificates` row and audits it. No journal entry is created. `entryId` must be a posted sale of the same company carrying an RS line.
- Verify: api tests.
- Tests: I-806, I-807.

## Step 8: Month list, month detail and close

- [x] Files: `apps/api/src/modules/owner/months.ts`, `routes.ts`, `apps/api/src/modules/periods/*` (reuse), `apps/api/src/modules/owner/aiSettings.ts` (pattern for the setting).
- Change: `GET /owner/months` (each open fiscal-year month with state and due date); `GET /owner/months/:month` returns the checklist, the documents per slot, the figures from `monthTaxSummary` (TVA due or credit, RS to pay, stamp, total), the RS-suffered comparison, the forecast lines for acompte and IS, the deadline with the profile, and `provisional`. `POST /owner/months/:month/close` `{ acceptGaps?: boolean }` calls `lockPeriod`; refused with the gap list unless the checklist is ready or `acceptGaps` is true; gaps accepted are written to the audit event. `PATCH /owner/settings/remote-declaration` (owner only, audited).
- Verify: api tests.
- Tests: I-808 … I-815.

## Step 9: Month sentences and copy

- [x] Files: `apps/web/src/pages/owner/explainMonth.ts`, `apps/web/src/i18n/fr.ts`.
- Change: `explainMonth(view)` builds the plain sentences ("TVA à payer pour novembre : …", credit case, RS suffered credited or missing, acompte and IS lines, the provisional notice, the due date and its assumption). All strings in `fr.ts` under `owner.month`, written with `design:ux-copy` (one name per thing, sentence case, no accounting codes).
- Verify: web unit tests.
- Tests: U-830 … U-836.

## Step 10: Months list and month page

- [x] Files: `apps/web/src/pages/owner/MonthsPage.tsx`, `MonthPage.tsx`, `queries.ts`, `AppRoutes.tsx`, `apps/web/src/styles/*`, `docs/design.md`.
- Change: `/gerant/mois` (list: one row per month with state and due date) and `/gerant/mois/:month` (four slots with upload by drop or pick, what is attached, what is missing; blockers list with links to the inbox; the sentences; deadline with the remote-declaration question shown once; close button). Follows the Clear ledger rules in `docs/design.md`; the Month page pattern is added there.
- Verify: web tests.
- Tests: W-801 … W-806.

## Step 11: Certificate sheet, matching and close dialog

- [x] Files: `apps/web/src/pages/owner/CertificateSheet.tsx`, `CloseMonthDialog.tsx`, `MonthPage.tsx`.
- Change: one-tap card for a read certificate (payer, month, base, rate, amount, the proposed sale) with "Modifier" to the full form; mismatch and ambiguity shown with both amounts; close dialog states what closing does, lists the gaps, and offers "Clôturer malgré tout" only when gaps exist.
- Verify: web tests.
- Tests: W-807 … W-812.

## Step 12: Share pack, navigation and Mon espace

- [x] Files: `apps/api/src/modules/owner/pack.ts`, `apps/web/src/layout/nav.ts`, `apps/web/src/components/palette/CommandPalette.tsx`, `apps/web/src/pages/owner/OwnerHomePage.tsx`, `apps/web/src/i18n/fr.ts`.
- Change: the accountant pack includes the month's certificates and statements in a `justificatifs/<month>` folder. A "Mois" entry in the owner nav and the palette. Mon espace shows the next action for the month being declared ("Il manque le relevé de novembre", "Novembre est prêt : à déposer avant le …") linking to the month page.
- Verify: api and web tests.
- Tests: I-817, W-813, W-814.

## Step 13: End to end, screenshots and build notes

- [x] Files: `e2e/tests/monthly-close.spec.ts`, `e2e/tests/screenshots.spec.ts`, `docs/design.md`, `docs/plans/2026-12-13-monthly-close/build-notes.md`, `docs/ship/monthly-close.md`.
- Change: the e2e flows below with the fake reader; screenshots of the month page (empty, in progress, ready, closed) and the certificate sheet; build notes with deviations and follow-ups.
- Verify: full suite, lint, typecheck, e2e.
- Tests: E-801 … E-804.
