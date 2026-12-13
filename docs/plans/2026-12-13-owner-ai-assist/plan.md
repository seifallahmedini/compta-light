# Plan: an easier owner flow, with AI reading of receipts

## Goal

For the gérant:

1. Booking a receipt is "check and confirm": a summary card with **Valider**, fields only when something is missing or on **Modifier**. True for PDFs and, with AI reading on, for phone photos.
2. Each supplier is remembered (by matricule fiscal or name): their usual category, TVA rate and withholding come back next time, and the duplicate-invoice check runs.
3. Owners land on a home made for them: what to set aside, documents waiting, missing documents, next dates.
4. The tax estimate explains itself in plain sentences, with what to do next.
5. **AI reading** (opt-in per company, off by default): a photo or PDF is read by Claude into the same proposal, with unsure fields highlighted, checked in code, never posted without **Valider**.

## Chosen approach

Brainstorm `docs/brainstorm/2026-12-13-owner-ai-assist.md`, Option B (user, 2026-12-13): Option A's simplifications plus opt-in AI reading of receipts. The assistant over the company's numbers (Option C) is left for a later slice.

## Scope

- **Owner categories.** A short list in plain words, each mapped to a chart account by code, used in the owner form instead of "6061 …" accounts:
  - Expenses: Fournitures (606), Téléphone et internet (626), Loyer et locations (613), Déplacements (6251), Repas et réceptions (6257), Logiciels et services (604), Honoraires (622), Frais bancaires (6278), Entretien et réparations (615), Assurances (616), Autres dépenses (DEFAULT_EXPENSE).
  - Sales: Prestations de services (705), Ventes de marchandises (707), Autres ventes (DEFAULT_REVENUE).
  - A category whose account is missing or archived in the company's chart falls back to the default account. The owner can still pick any account through "Autre compte…" (the accountant's picker).
- **Supplier memory.**
  - A document's proposal looks up the partner by matricule fiscal, then by name (case and accents ignored).
  - The partner's usual account, TVA rate (new `partners.default_tax_code`) and RS are applied.
  - Confirming creates the partner when it is new (with the MF read on the document) and sends `partnerId`, so the existing duplicate check runs.
  - "Retenir pour ce fournisseur", ticked by default for a new partner, saves the category and rate on the partner. Totals and dates are never taken from memory.
- **Better reading of PDF text** (no AI): supplier name (first meaningful line above the MF), invoice number ("Facture n°", "N°", "Réf"), TVA rate from HT and TVA.
- **A proposal per document**, built in the domain from suggestions + partner memory + defaults: kind, partner, date, reference, total TTC, TVA rate, stamp, category or account, RS, plus a confidence per field and the list of missing fields. The inbox shows supplier and amount from it.
- **Summary-card confirm.**
  - When nothing required is missing: "Papeterie du Lac, 120,000 DT, 18 novembre 2026, Fournitures" with **Valider** (posts), **Modifier** (opens the fields) and "Garder en brouillon".
  - Unsure fields (low or medium confidence, failed checks) are marked and open the fields.
  - A ticket without a number gets the reference "Ticket du <date>" and a suffix from the document id, so the duplicate check does not collide.
  - "Joindre à…" becomes a searchable list.
- **AI reading.**
  - Setting "Lecture automatique des documents" per company, owner only, off by default, with a consent screen (what is sent, to whom, retention, no training, how to turn it off). Turning it on or off is audited with the time and the user.
  - When on, after upload the web calls `POST /documents/:id/read`. The API reads the file and calls Claude (`claude-haiku-5-5`) with a fixed prompt and a strict structured output: supplier name as printed and in Latin letters, MF, date, number, totals per TVA rate, stamp, total TTC; each with a confidence and the text it came from.
  - Code checks: HT + TVA + stamp = TTC (±0.001), known rates, date not in the future and in a plausible range, MF format, amounts with 3 decimals.
  - A failed check or a low-confidence total retries once with `claude-sonnet-5-5`; still failing, the field is flagged. Never auto-corrected.
  - Result merged into `documents.suggestions` with `source: 'ai'`. Text rules keep priority for exact matches (MF read in the text layer). Audit `document.ai_read` (model, outcome, retried; never content).
  - Timeout 20 s; rate limit 60 reads per company per 10 minutes. If AI is off, not configured, failing or slow, the document keeps its text-rule proposal and the UI says the reading was not possible.
  - The API key lives in server config (`ANTHROPIC_API_KEY`); without it the setting does not appear.
- **Owner home** at `/` in the owner view: "À mettre de côté" (link to Impôts), documents waiting and missing (links to Documents), the next two dates, a short owner to-do. The accountant dashboard stays for the accountant view.
- **Tax estimate in sentences** on Impôts: 3 to 5 sentences generated in code from the forecast (projected profit or loss, which tax applies and why, credits, the balance date) and "Que faire maintenant" (instalment overdue or due, missing documents, last year's tax missing).
- **An evaluation script** (`apps/api/scripts/ai-eval.ts`) that reads a local folder of receipts and a CSV of expected values, and prints accuracy per field and per model. Not run in CI; the data stays outside the repo.

## Out of scope

- The assistant answering questions (Option C).
- Sending TEIF XML to the AI (it is parsed in code).
- HEIC conversion, client-side crop or rotation, offline capture.
- Bulk auto-posting without confirmation ("Autopilot").
- Editing the category-to-account mapping in the UI (the accountant changes accounts per supplier or per entry).
- Email reminders for missing receipts.
- Other AI providers; batch reading.
- INPDP filings and the lawyer's opinion (outside the code; listed as a launch condition for other companies).

## Decisions

- **D1 AI behind an interface.** `app.ai` is a `ReceiptReader` decorated in `buildApp` (like `onTenantCreated`). The real one uses `@anthropic-ai/sdk` `messages.parse` with a Zod output schema; tests use a fake. No network call in any test.
- **D2 Consent on the company.** New columns `tenants.ai_reading_enabled_at` and `ai_reading_enabled_by`. Null means off. Only an owner can change it; the accountant sees its state.
- **D3 Reading is a separate call.** Upload stays fast and transactional; the read runs outside the upload transaction (file read in one transaction, model call outside, result saved in another), so a slow model never holds a database transaction.
- **D4 Base64 from the backend only.** Images (JPEG, PNG) as image blocks, PDFs as document blocks; no Files API, no batch (nothing retained there). Files above 10 MB are already refused at upload.
- **D5 The model gets no tools,** and document text is never treated as instructions: the system prompt says so, and the output schema is strict.
- **D6 Memory in code.** Supplier memory is data on `partners`, applied by the domain proposal builder; the prompt never contains past corrections or other companies' data.
- **D7 Proposal in the domain.** `buildProposal(suggestions, partner, defaults, categories)` is pure and unit-tested; the API adds the partner lookup and returns `proposal` with each inbox document.
- **D8 Confidence model.** `high` = exact text-layer match or AI high with passing checks; `medium` = AI medium, or a value from memory (category, rate); `low` = AI low or a failed check. Missing or low required fields open the form.
- **D9 Explanations in code.** The tax sentences and the "Que faire" list are pure functions over the forecast view, in the web app, with the numbers formatted from the forecast. No AI involved.
- **D10 Copy and design** follow `docs/design.md` (Clear ledger, unslop rules, the owner-space section). The summary card is the new reusable pattern; unsure fields use the existing warning tone, not a new colour.

## Risks and mitigations

- **A misread amount gets posted.** Checks in code, confidence marks, the card only offers "Valider" when every required field is present and not low; the owner reads the amount on the card next to the preview.
- **Legal (data sent abroad).** Off by default, owner-only consent screen, audited; launch condition for other companies: INPDP declaration and transfer authorization, lawyer's opinion. For TitanCore SUARL the owner decides.
- **Prompt injection through a document.** No tools, strict schema, values validated in code, text shown to the owner as data.
- **Wrong category from memory.** Memory is applied only after the owner confirmed it once; it shows as "medium" (visible), and "Modifier" is one click.
- **Model names or prices change.** Models are config values (`AI_MODEL`, `AI_FALLBACK_MODEL`), checked at startup only for presence, not hard-coded in logic.
- **Accuracy unknown on Tunisian tickets.** The evaluation script and open question 2; the feature stays opt-in.

## Open questions

The plan assumes the default in brackets.

1. Is sending receipts to Anthropic (US) acceptable for TitanCore SUARL? [Yes for your company, opt-in; not offered to others before the filings.]
2. Can you provide 20 to 50 real receipts and expected values, kept out of the repo, for the evaluation script? [Synthetic fixtures for tests; real evaluation when you have them.]
3. The category list above: right for you? [Use it; the accountant can change accounts per supplier.]
4. Owner home replaces the dashboard in the owner view? [Yes; the full dashboard stays in the accountant view.]
5. Tickets without a number: "Ticket du <date>" as reference? [Yes.]
