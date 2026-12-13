# Implementation: an easier owner flow, with AI reading of receipts

Branch `feature/owner-ai-assist` (stacked on `feature/owner-space`). One commit per step: `owner-ai-assist: step N - <title>`. Tests first (IDs in `test-spec.md`). UI steps load `frontend-design` and `design:ux-copy` and read `docs/design.md` first.

## Step 1: Owner categories and the document proposal

- [ ] Files: `packages/domain/src/owner/categories.ts`, `packages/domain/src/owner/proposal.ts`, `packages/domain/src/schemas/documents.ts`, `packages/domain/src/index.ts`.
- Change: `OWNER_CATEGORIES` (code, label, kind, account code or default role); `resolveCategory(code, accounts, system)` with fallback; `categoryOfAccount(accountId, …)`. `buildProposal(input)` merges suggestions (text and AI), partner memory and defaults into `DocumentProposal` (kind, partnerId, partnerName, date, reference, totalTtc, taxCode, stamp, accountId, categoryCode, rsCode, `confidence` per field, `missing` list, `source` per field). Zod `DocumentProposalSchema`; `DocumentSchema` gains optional `proposal`. Suggestion fields gain optional `confidence` and `source`.
- Verify: domain tests.
- Tests: U-701 … U-710.

## Step 2: Richer reading of PDF text

- [ ] Files: `packages/domain/src/documents/suggest.ts`.
- Change: `suggestFromText` also returns `partnerName` (first meaningful line before the MF line, not a label like "Facture"), `reference` ("Facture n°", "N°", "Réf", "Ticket"), `taxCode` from HT and TVA when they match 19/13/7 % within 0.01; text-layer values get `confidence: 'high'`, `source: 'text'`.
- Verify: domain tests on synthetic texts.
- Tests: U-711 … U-715.

## Step 3: Supplier memory and AI consent columns

- [ ] Files: `apps/api/drizzle/0032_owner_ai.sql`, `apps/api/src/db/schema/partners.ts`, `apps/api/src/db/schema/core.ts`, `packages/domain/src/schemas/partners.ts`.
- Change: `partners.default_tax_code` (text, nullable, checked against known codes); `tenants.ai_reading_enabled_at` (timestamptz) and `ai_reading_enabled_by` (uuid, users). Partner schema exposes `defaultTaxCode`.
- Verify: api tests.
- Tests: I-701, I-702.

## Step 4: Proposal on documents and confirm with memory

- [ ] Files: `apps/api/src/modules/documents/{repo,confirm,proposal}.ts`, `routes.ts`.
- Change: list and get return `proposal` for inbox receipts (partner looked up by MF then normalized name, inside the tenant transaction). `POST /documents/:id/confirm` accepts `{ kind: 'quick', input, post, remember }`: when `input.partnerId` is null and a name or MF is given, finds or creates the partner (kind by entry kind, MF only when valid); sends `partnerId` so the duplicate check runs; `remember` saves `defaultAccountId` and `defaultTaxCode` on the partner. Reference for tickets without number built by the web (step 8).
- Verify: api tests.
- Tests: I-703 … I-709.

## Step 5: AI reader interface, Claude client and checks

- [ ] Files: `packages/domain/src/ai/reading.ts` (schema + checks), `apps/api/src/ai/{reader,anthropic,fake}.ts`, `apps/api/src/config.ts`, `apps/api/.env.example`, `apps/api/src/app.ts`, `apps/api/package.json` (`@anthropic-ai/sdk`).
- Change: `AiReadingSchema` (Zod, every field `{ value, confidence, sourceText }`, amounts as strings) and `checkReading(reading, today)` → normalized values in millimes, failed checks, per-field confidence after checks. `ReceiptReader` interface `{ read({ bytes, mime, model }) }`. Anthropic implementation: system prompt (French/Arabic receipts, 3-decimal TND, untrusted content), image or document block, `messages.parse` with the output schema, timeout. Config: `ANTHROPIC_API_KEY` (optional), `AI_MODEL` (default `claude-haiku-5-5`), `AI_FALLBACK_MODEL` (default `claude-sonnet-5-5`), `AI_TIMEOUT_MS` (20000). `app.ai` decorated (null without a key); `buildApp` accepts an override for tests.
- Verify: domain tests for the checks; api test that the client builds the right request with the SDK's request mocked at the HTTP boundary.
- Tests: U-720 … U-727, I-710, I-711.

## Step 6: Consent setting

- [ ] Files: `apps/api/src/modules/owner/aiSettings.ts`, `routes.ts`, `apps/api/src/audit.ts`, `packages/domain/src/schemas/owner.ts`.
- Change: `GET /owner/ai-settings` → `{ available, enabled, enabledAt, enabledBy }` (available = key configured). `PUT /owner/ai-settings { enabled }`, owner only (403 for accountant), 409 `AI_UNAVAILABLE` without a key. Audit `ai.reading_enabled` / `ai.reading_disabled`.
- Verify: api tests.
- Tests: I-712 … I-715.

## Step 7: Reading a document with AI

- [ ] Files: `apps/api/src/modules/documents/read.ts`, `routes.ts`, `apps/api/src/audit.ts`.
- Change: `POST /documents/:id/read`: refuses when the setting is off (409 `AI_DISABLED`), not configured (409 `AI_UNAVAILABLE`), not a receipt or already linked (409). Loads the file in one transaction, calls the reader outside any transaction, runs `checkReading`; on failed checks or low total confidence retries once with the fallback model; merges into suggestions (`source: 'ai'`, text-layer exact values kept) and saves in a new transaction; audit `document.ai_read` with model, outcome (`ok`, `checks_failed`, `error`, `timeout`) and `retried`. Reader errors and timeouts return 200 with the unchanged document and `reading: { outcome }` so the UI can say it. Rate limit 60 per company per 10 minutes.
- Verify: api tests with the fake reader.
- Tests: I-716 … I-724.

## Step 8: Summary-card confirm

- [ ] Files: `apps/web/src/pages/owner/ConfirmDocumentSheet.tsx`, `ProposalCard.tsx` (new), `CategoryPicker.tsx` (new), `queries.ts`, `apps/web/src/i18n/fr.ts`, styles.
- Change: the sheet opens on a summary card built from `proposal` when nothing required is missing or low: supplier, amount, date, category, with marks on medium fields; **Valider** posts, **Modifier** opens the form, "Garder en brouillon". The form uses the proposal as initial values, a category picker in plain words ("Autre compte…" opens the account picker), "Retenir pour ce fournisseur", and builds the ticket reference when the number is empty. Sends `partnerId` when the proposal has one, and `remember`.
- Verify: web tests.
- Tests: W-701 … W-708.

## Step 9: Inbox rows, reading state and searchable attach

- [ ] Files: `apps/web/src/pages/owner/DocumentsPage.tsx`, `AttachPicker.tsx` (new), styles, copy.
- Change: inbox rows show supplier and amount from the proposal (file name as secondary); after upload, when AI reading is on, each new receipt is read (`POST /documents/:id/read`) with a "Lecture…" state on its row; failure shows "Lecture impossible, complétez à la main". "Joindre à…" becomes a filterable list (search by supplier, amount, date).
- Verify: web tests.
- Tests: W-709 … W-713.

## Step 10: Consent screen

- [ ] Files: `apps/web/src/pages/owner/AiReadingSetting.tsx` (new), `DocumentsPage.tsx`, `AccountantPage.tsx`, copy, styles.
- Change: a line on Documents ("Lecture automatique : désactivée. Activer…") opening a dialog that states what is sent (the document file), to whom (Anthropic, États-Unis), what happens to it (not used for training, not kept after the reading), that every reading is recorded, and how to turn it off; buttons "Activer la lecture automatique" / "Pas maintenant". Shown to owners only; accountants see the state. Hidden when not available.
- Verify: web tests.
- Tests: W-714 … W-717.

## Step 11: The tax estimate in sentences

- [ ] Files: `apps/web/src/pages/owner/explainForecast.ts` (new), `TaxForecastPage.tsx`, copy, styles.
- Change: `explainForecast(view)` returns sentences (profit or loss and projection, which tax applies and why, credits from withholding and instalments, the balance and its date or the surplus) and `nextActions(view, missingCount)` (overdue instalment, next instalment, missing documents, last year's tax to enter). Rendered under the headline as "En clair" and "Que faire maintenant".
- Verify: unit tests on the pure functions, web test on the page.
- Tests: W-718 … W-723.

## Step 12: Owner home

- [ ] Files: `apps/web/src/pages/owner/OwnerHomePage.tsx` (new), `apps/web/src/AppRoutes.tsx` (index route picks by view), copy, styles.
- Change: greeting-free title "Mon espace"; the "À mettre de côté" figure (compact) linking to Impôts; "À traiter" (documents waiting, missing documents) linking to Documents tabs; the next two dates from the deadlines; one-line "Que faire maintenant" from step 11; a drop target to add documents directly. Empty and no-fiscal-year states in plain words.
- Verify: web tests.
- Tests: W-724 … W-728.

## Step 13: Evaluation script

- [ ] Files: `apps/api/scripts/ai-eval.ts` (new), `apps/api/package.json` (script `ai:eval`), `docs/ai-reading.md` (new).
- Change: reads a folder of receipts and `expected.csv` (file, partner, date, reference, total, rate), runs the reader with each model given, applies `checkReading`, prints accuracy per field and model, cost estimate, and mismatches. Refuses to run without an explicit folder outside the repo. The doc explains how to run it, the consent and legal conditions, and the configuration.
- Verify: unit test of the scoring with a fake reader.
- Tests: U-728, U-729.

## Step 14: End-to-end, screenshots and docs

- [ ] Files: `e2e/tests/owner-ai.spec.ts` (new), `e2e/tests/screenshots.spec.ts`, e2e fixtures (a fake reader enabled through config in test mode), `docs/design.md`, `docs/ship/owner-ai-assist.md`.
- Change: owner flow end to end with a known supplier and a photo read by the fake reader; screenshots light, dark and mobile of the home, the summary card, the consent dialog and the Impôts explanation; design section "Owner flow, second pass".
- Verify: full suite, lint, typecheck.
- Tests: E-701 … E-704.
