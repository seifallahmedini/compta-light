# Brainstorm: an easier owner flow, with AI where it helps

## Goal

The gérant should be able to drop a receipt and be done in a few seconds, always know what is left to do, and understand the tax figure without knowing accounting. AI is used only where it removes real typing or real confusion, never where it could invent a figure the owner then relies on.

Concretely:

1. Booking a receipt becomes "check and confirm", not "fill a form", also for phone photos.
2. The app remembers each supplier: once confirmed, the next invoice from them is pre-filled.
3. Owners land on a home made for them: what to set aside, what is waiting, the next date. No accounting vocabulary.
4. The tax estimate explains itself in plain sentences ("Mettez de côté X DT parce que…").
5. Optionally, the owner can ask questions about their own numbers and get answers built only from the app's figures.

## Context from the codebase

**Friction in the current owner flow** (`apps/web/src/pages/owner/`, `docs/plans/2026-12-12-owner-space/`):

- Booking a receipt (`ConfirmDocumentSheet.tsx`, `ReceiptForm`) asks for 8 controls: kind, supplier name (always typed), date, invoice number (always typed, required), total, TVA rate (always 19 % by default, even when HT and TVA were read), stamp, and an account picker showing "6061 …" codes.
- A **photo gets no suggestions at all**: everything is typed. A PDF with text gets date, TTC, stamp and the supplier MF, and the MF is only shown as a hint, never used.
- The form sends `partnerName` only, never `partnerId`, and `rsCode: null`. So the duplicate-invoice check (which needs `partnerId`, `modules/entries/quick.ts`) never runs, the supplier's usual account and RS are never used, and no supplier is remembered.
- The inbox list shows file names only, no supplier or amount. "Joindre à…" is a `<select>` of long strings. HEIC is not accepted. The PDF preview does not show on phones.
- **Owners land on the accountant dashboard** (`Dashboard.tsx`): setup steps "Ouvrir l'exercice comptable", "Vérifier le plan comptable", figures linking to the general ledger, to-dos about "brouillons" and "rapprochements". Nothing about "À mettre de côté" or the inbox.
- Impôts shows a correct table but no sentence saying why the amount is what it is or what to do next. Its empty state links to an accountant screen.

**What exists to build on:**

- `partners` (name, unique MF per company, `defaultAccountId`, `rsCode`). The TEIF import already finds the supplier by MF, applies their account and RS, and can remember the chosen account (`rememberAccount`, `modules/imports/teif.ts`). That is the only "learning" today; nothing looks at past bookings.
- `suggestFromText` (regex: date, MF, totals) runs at upload with pdf.js; suggestions are stored in `documents.suggestions` (jsonb). Natural home for richer suggestions with a confidence per field.
- The forecast (`modules/owner/forecast.ts`, `forecastYearEnd`) returns every part of the figure, so plain-language explanations can be generated from it without AI.
- `buildTodo`, `TodoCard`, `Deadlines`, toasts with undo, the command palette, the owner nav (`layout/nav.ts`).

**Infrastructure for an AI call:** none today: no outbound HTTP, no queue. Config is a Zod schema (`apps/api/src/config.ts`); `buildApp` decorates swappable services (`onTenantCreated`), which is the pattern for an `app.ai` client tests can replace. Per-route rate limits exist (`@fastify/rate-limit`). Audit actions are a typed union (`apps/api/src/audit.ts`). **Nothing leaves the server today**: AI would be the first outside data flow.

## Outside research

- **Reading receipts with Claude.** All current models read images and PDFs and support structured outputs (`messages.parse` with a Zod schema in `@anthropic-ai/sdk`). `claude-haiku-5-5` costs about $0.10 / $0.50 per million tokens: a one-page receipt is roughly $0.0002. Send the rare low-confidence or inconsistent cases to `claude-sonnet-5-5` ($2 / $10). Images up to 10 MB; rotated or tiny photos cause mistakes, so straighten and crop before sending. TEIF XML stays parsed in code. ([models](https://platform.claude.com/docs/en/about-claude/models/overview), [pricing](https://platform.claude.com/en/docs/about-claude/pricing), [PDF](https://platform.claude.com/docs/en/build-with-claude/pdf-support), [vision](https://platform.claude.com/docs/en/build-with-claude/vision), [structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs))
- **Accuracy practices.** One value, a confidence and the source text per field; then checks in code: HT + TVA + stamp = TTC, known TVA rates, date inside the year and not in the future, MF format, duplicates by MF + number + total. If a check fails, flag or retry on the larger model, never auto-correct. Amounts as strings, parsed to millimes in code ("12.500" is twelve and a half dinars). Ask for the supplier name as printed and a Latin version for Arabic receipts.
- **Learning from corrections** belongs in code, not in the model: a per-supplier rule (MF → usual account, rate, RS) applied after extraction, as Dext's supplier rules do. Rules never change extracted totals or dates. ([Dext](https://help.dext.com/en/s/article/using-supplier-and-customer-rules))
- **Comparable apps.** Pennylane: "Copilot" proposes and the user validates, automation is opt-in per process; reading invoices, suggested categories, a chat over the company's data, automated requests for missing documents; it stresses no training on customer data. Qonto: weekly reminders for missing receipts, inbox zero. Indy warns that general chatbots are confidently wrong about bookkeeping. Users value capture in seconds, pre-filled fields and plain explanations; they distrust silent automation and invented figures. ([Pennylane AI](https://www.pennylane.com/fr/intelligence-artificielle), [Qonto](https://support-es.qonto.com/hc/en-us/articles/23950934885393-How-can-Qonto-help-me-to-collect-missing-receipts), [Indy](https://www.indy.fr/guide/comptabilite-en-ligne/ia/))
- **Guardrails for an assistant over their numbers.** Every figure comes from a tool calling the app's own queries; the server checks that each number in the answer appears in a tool result; answers list their sources; tools are read-only; document text is passed as untrusted data; a disclaimer points to the accountant. ([Anthropic guardrails](https://platform.claude.com/docs/en/test-and-evaluate/strengthen-guardrails/mitigate-jailbreaks.md))
- **Data retention.** Anthropic does not train on API customer content; prompts and outputs are not retained by default for Haiku, Sonnet and Opus 5.5; the Files API and batch keep data, so send base64 from the backend only. The contracting entity outside the EEA is Anthropic, PBC (US). ([retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention), [commercial terms](https://www.anthropic.com/legal/commercial-terms))
- **Tunisian law.** Organic Law 2004-63: processing personal data needs a declaration to the INPDP, and any transfer abroad needs prior INPDP authorization; express consent is the main basis; unauthorized transfer is punishable (art. 90). A GDPR-style reform was still in parliament in May 2026 (adoption not confirmed). Invoices are mostly company data, but a sole trader's name and MF are personal data. So: AI off by default, opt-in per company with a clear French consent screen, manual entry always available, consent logged, and a lawyer's opinion plus INPDP filings before offering it to other companies. ([DLA Piper](https://www.dlapiperdataprotection.com/?t=law&c=TN), [Business News, Feb 2026](https://businessnews.com.tn/2026/02/27/donnees-personnelles-le-parlement-se-penche-sur-la-modernisation-de-la-legislation-tunisienne/1390118/))

**Conflicts resolved:** the researcher suggests few-shot examples of past corrections in the prompt; the codebase already has the supplier-memory pattern in TEIF, so memory stays in code (deterministic, testable, no data sent), and the prompt stays generic. The tax explanation does not need AI: the forecast already holds every part, so sentences are generated in code, which cannot invent a figure.

## Options

### Option A: Easier flow, no AI

- **How it works.**
  - **Supplier memory**: the MF read on a document, or the name typed, finds the supplier; their usual account, TVA rate and RS are applied; the duplicate check runs. Confirming a new supplier creates it. "Toujours classer ainsi" saves the choice.
  - **Shorter confirm**: a summary card ("Papeterie du Lac, 120,000 DT le 18/11, Fournitures de bureau") with "Valider" and "Modifier"; fields only open on "Modifier" or when something is missing. Categories in plain words (a short owner list mapped to accounts) instead of "6061 …".
  - **Better reading of PDFs**: supplier name, invoice number and TVA rate added to the text rules.
  - **A home for owners**: "À mettre de côté", documents waiting, missing documents, the next date, and owner-friendly to-dos; the accountant dashboard stays for accountants.
  - **The tax estimate in sentences**, generated from the forecast ("Votre bénéfice projeté est de… L'impôt sur les sociétés (20 %) est plus élevé que l'impôt minimum, c'est donc lui que vous payez…"), plus "what to do next".
  - Inbox rows show supplier and amount; HEIC accepted; "Joindre" becomes a searchable list.
- **Pros.** No data leaves the server, no legal step, no cost, fully testable. Removes most typing for repeat suppliers and PDFs.
- **Cons.** Photos still need typing the first time; no answers to free questions.
- **Effort.** M.

### Option B: Option A + AI reading of receipts (opt-in)

- **How it works.** Everything in A, plus:
  - **"Lecture automatique"** setting per company, off by default, with a consent screen (what is sent, to Anthropic in the US, not used for training, not kept), recorded in the audit log, revocable.
  - When on, a photo or a PDF is read by `claude-haiku-5-5` with structured output: supplier name (as printed and in Latin letters), MF, date, number, lines or totals per TVA rate, stamp, each with a confidence and the text it came from. Checks in code (totals, rates, dates, MF); a failed check or low confidence retries once with `claude-sonnet-5-5`, then flags the field.
  - Supplier memory is then applied on top, so a known supplier gets their usual category; for a new supplier the model also proposes one category from the owner list.
  - Fields the AI was unsure of are highlighted in the summary card; nothing is posted without "Valider".
  - Runs in the request at upload with a short timeout; if the AI is off, unreachable or slow, the document simply keeps the text-rule suggestions.
  - The API key lives in server config only; without a key the feature does not appear.
- **Pros.** Photos become "check and confirm"; Arabic and French tickets handled; costs fractions of a millime per document; safe defaults.
- **Cons.** First outside data flow: needs consent design now and INPDP filings before other companies use it; accuracy must be measured on real Tunisian receipts; upload gets a few seconds slower when on.
- **Effort.** M+ (A plus about a third).

### Option C: Option B + an assistant over their numbers

- **How it works.** Everything in B, plus a "Poser une question" panel in the owner space: "Combien j'ai dépensé en loyer cette année ?", "Pourquoi je dois mettre 18 000 DT de côté ?". The model only answers through read-only tools over the app's own queries (forecast, expenses by category and period, missing documents, deadlines); the server rejects an answer containing a number that no tool returned; each answer lists its sources and links; a disclaimer points to the accountant. Same opt-in as B.
- **Pros.** The most "intelligent" feel; explains anything on demand.
- **Cons.** The riskiest part: wrong-but-confident answers on tax questions, prompt injection from document text, more tests and guardrails, more data sent per question. Much of its value is covered by A's plain-language explanations.
- **Effort.** L.

## Risks

- **AI misreads an amount.** Checks in code, confidence highlighting, mandatory "Valider", supplier memory never overrides totals.
- **Legal.** Transfer abroad needs INPDP authorization: keep AI off by default, opt-in with logged consent, and do not offer it to other companies before the filings and a lawyer's opinion. For your own company you decide.
- **Prompt injection** through document text: extraction calls have no tools and a strict output schema; for the assistant (C), document text only as untrusted tool results and read-only tools.
- **Owner categories vs the chart.** A plain list mapped to accounts could hide choices the accountant cares about: the accountant keeps the mapping and can change it; every entry stays a normal, reviewable entry.
- **Cost and latency.** Haiku per receipt is negligible; a timeout and the text-rule fallback keep upload responsive.

## Open questions

1. AI or not: is sending receipts to Anthropic (US) acceptable for your company now, knowing it is opt-in and that other companies would need the INPDP filings first?
2. Do you have 20 to 50 real receipts (photos and PDFs, kept out of the repo) to measure accuracy before turning it on?
3. The owner category list: a short default list (Fournitures, Télécom, Loyer, Déplacements, Repas, Logiciels, Honoraires, Banque, Autres) mapped to the chart, editable by the accountant. Does that match how you think about expenses?
4. Should the owner home replace the dashboard for owners, or sit beside it?
5. The assistant (C): now, or after B has been used for a while?

## Recommendation (tentative)

**Option B.** Option A is the foundation and does most of the simplification on its own (supplier memory, one-tap confirm, an owner home, the tax estimate in sentences). Adding AI reading for photos removes the biggest remaining chore, safely: off by default, consent logged, checks in code, nothing posted without "Valider". Keep the assistant (C) for a later slice, once real use shows which questions owners ask; the plain-language tax explanation already answers the most common one.
