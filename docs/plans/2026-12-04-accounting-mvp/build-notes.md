# Build notes: Accounting MVP (in progress)

## Branch

`feature/accounting-mvp` (from `main`, which holds the brainstorm and plan docs)

## Steps completed

| Step                              | Commit                   | Tests                      |
| --------------------------------- | ------------------------ | -------------------------- |
| 1 Monorepo scaffold               | `accounting-mvp: step 1` | T-001                      |
| 2 Money + lint rule               | `accounting-mvp: step 2` | U-002-01..09               |
| 3 Postgres, Drizzle, test harness | `accounting-mvp: step 3` | I-003-01..02               |
| 4 Fastify skeleton                | `accounting-mvp: step 4` | I-004-01..03               |
| 5 Auth + sessions                 | `accounting-mvp: step 5` | U-005-01..03, I-005-01..07 |
| 6 Tenant context + RLS            | `accounting-mvp: step 6` | I-006-01..04               |
| 7 Web skeleton + design direction | `accounting-mvp: step 7` | W-007-01..03               |
| 8 Playwright harness + e2e CI     | `accounting-mvp: step 8` | E-008-01, I-008-01         |
| 9 SCE account code rules          | `accounting-mvp: step 9` | U-009-01..06               |

## Deviations from the plan

- **Zod v4** instead of v3: `fastify-type-provider-zod` v7 requires it.
- **Runtime role via `SET LOCAL ROLE app_user`** instead of a second login role: one connection string; every tenant-scoped transaction switches to `app_user` (no BYPASSRLS, owns nothing), so RLS always applies. RLS is ENABLEd but not FORCEd, because the owner connection is the deliberate "system" path for sign-up and sessions. `users` and `sessions` are revoked from `app_user`.
- **Test database:** each test file gets its own freshly migrated database. It uses `TEST_DATABASE_URL` when set (CI service container, local server) and falls back to Testcontainers when Docker is available. The build sandbox had no Docker registry access, so tests ran against a local Postgres 16. CI uses Postgres 17.
- **E2E DB setup** happens in the API's `start:e2e` script (ensure DB → migrate → start), because Playwright starts web servers before `globalSetup`.
- **Playwright pinned to 1.63.0** to match the browser build available in the sandbox. Bump freely in CI.
- **`@vitejs/plugin-react` v5** (v6 needs Vite 8).
- Added tests beyond the spec: atomic sign-up rollback, session token stored only as a hash, cross-tenant insert blocked, `app_user` can't read `users`, post-login redirect regression (web).
- No `test-writer` subagent exists in this environment, so tests were written first by the main agent, step by step.

- **Step 10:** 16 system roles instead of the 9 in the plan (default revenue and expense, TVA on fixed assets, TVA credit and payable, timbre on both sides, cash). The chart seed runs inside the sign-up transaction, so a company never exists without its chart. The seed is still `sce-chart.draft.csv`, pending the accountant's review; a trigger guarantees every role points to a postable, non-archived account of the same company.
- **Step 11:** creating a sub-account under a system account (e.g. 53211 BIAT under 5321 Banque) moves the role to the new sub-account instead of refusing, because that is the most common case. Search and class filtering happen in the browser (601 rows). The "parent has entry lines" check is deferred to step 14, when entry lines exist.
- **Step 12:** the dashboard's setup checklist now reads real data: step 2 ticks itself once a fiscal year exists, and the next step links to its screen.
- **UI passes:** five visual iterations with the user (see `docs/design.md`); the current direction is "clear ledger" with light and dark themes.

## Design decisions

- `docs/design.md` created at step 7 (ledger-book direction: ruled rows, double rule under final totals, ink blue, red ink for problems, olive for balanced). Olive darkened to `#4E6E31` to pass AA on the sidebar background.
- Screens reviewed via screenshots; fixed the mobile shell height and a too-faint margin rule.

- **Step 16 (entries UI):** inputs in the lines grid sit flush in their cells (outline on hover/focus) so the grid reads as a ledger; a posted entry's totals sit on a double underline. Amount columns are right-aligned to the same edge in header, inputs and totals.
- **Step 16 UX:** account picker accepts number or label words (accent-insensitive) and only offers postable, active accounts; an exact number + Tab picks it. A new line is pre-filled with the balancing amount on the right side. Ctrl/⌘ S saves the draft, Ctrl/⌘ Entrée posts. Server 422 errors are shown as a list of French sentences (`fr.entries.errors`). Dashboard step 4 links to the form and, with step 3, is ticked once a posted entry exists.

- **Step 17 (report queries):** opening balances count every posted movement before the period for balance sheet accounts (classes 1–5), but only movements since the start of the fiscal year for income and expense accounts (6–7), so a February balance shows January's revenue and a new year starts them at zero. Class subtotals add each column as displayed. A summary account's grand livre (e.g. 411) includes its sub-accounts. Journal listings follow number order, so an entry posted later with an earlier date comes after.

- **Step 18 (reports UI):** three screens under "États": Balance générale, Grand livre, Journaux. The period (`?du=…&au=…`) lives in the URL, defaults to the fiscal year containing today and offers the year or any of its months in one pick. Drill-down: account code in the balance → its grand livre for the same period → the entry. The grand livre accepts a summary account (e.g. 411) and then shows each line's sub-account. Balances read "1 190,000 D / C". CSV export sits in each report's header; files use `;`, comma decimals, CRLF and a BOM so Excel FR opens them directly.

- **Step 19 (PDF):** pdfmake 0.3 on the server with the standard Helvetica font (WinAnsi covers French), so no font files ship and URL loading is disabled. Every page carries the company name, matricule fiscal, report title and period, plus "Page x / y" and the print date. The balance prints landscape with class subtotals; the grand livre and journals print portrait. A journal PDF was added alongside the two in the plan. Each report header has CSV and PDF buttons.

- **Step 20 (tax rates):** open question 3 answered by research (`docs/research/2026-12-05-rs-rates-and-teif.md`), to be confirmed by the accountant. Rates live in `TAX_RATES` (domain) and are upserted into the global `tax_rates` table after every migration; companies can read but not change them. Migration numbers moved on (0009/0010) because earlier steps added migrations.

- **Step 21 (partners):** "Tiers" screen and `/partners` API. The matricule fiscal is optional (individuals), validated with the TEIF guide's rules, stored canonical (`1234567RAM000`, DB check) and shown printed (`1234567R/A/M/000`); unique per company. Search ignores accents and MF separators. A supplier can carry its usual RS code, used by quick entry. `entry_lines.partner_id` now references `partners`.

- **Step 22 (quick entry):** "Saisir une facture" (`/ecritures/facture`). `buildQuickEntry` (domain) runs in the browser for the live preview and again on the server (`POST /entries/quick`), which saves a draft in VT or AC. TVA is computed once per rate on the rate's total base; purchases of class 2 accounts recover TVA on TVA_DEDUCTIBLE_FIXED_ASSETS. RS is computed on the TTC without the timbre and reduces what the partner is owed (purchase: RS_PAYABLE; sale: RS_RECEIVABLE). A printed TTC up to 5 millimes per taxed rate away is absorbed on ROUNDING, beyond that it is refused. Entry lines now carry `partnerId`, `taxCode` and `taxBase` (kept by the manual form and by reversals, ready for the TVA return). The same supplier invoice number cannot be entered twice. The new-partner dialog opens from the picker ("Créer « … »").
- Fixed during QA: the partner dialog rendered inside the invoice form submitted it (nested forms); it now renders outside.

- **Step 23 (TEIF parser):** open question 4 answered by research: the parser follows TTN's official XSD 1.8.8 (versions 1.8.1–1.8.8 accepted, no namespace) and the guide's code lists (I-1601 timbre, I-1602 TVA, I-1603 other such as FODEC; I-171/176/177/178/180 amounts; I-62/I-64 parties; I-31 issue date). Amounts accept a decimal comma (before 1.8.8) and up to five decimals, rounded to the millime. DOCTYPE declarations are refused (no entity expansion). The signature is detected but not verified; the TTN reference is read from `RefTtnVal`. Fixtures are hand-written from the schema (see their README) until real invoices arrive. Test U-023-03 uses 1.8.7 as the second version since 1.8.9 does not exist.

- **Step 24 (TEIF → purchase):** `teifToPurchase` (domain) maps a parsed invoice to the quick-entry purchase input, so imports and typed invoices share `buildQuickEntry`. The buyer's matricule must match the company's (`TEIF_WRONG_BUYER`); when the company's own MF is not in the official format it is flagged, not blocking. Lines use the supplier's usual expense account (new `partners.default_account_id`, set in the Tiers dialog) or DEFAULT_EXPENSE, flagged for review. FODEC and other taxes become a cost line bearing the TVA rate whose base includes them. Credit notes (I-12) are refused for now with a message. The import service (`modules/imports/teif.ts`) finds or creates the supplier by MF (a customer becomes "both"), refuses the same file (`DUPLICATE_FILE`) and the same supplier invoice, typed or imported (`DUPLICATE_INVOICE`), and stores the file as received in `imports.content` (companies cannot rewrite it). Deleting the draft frees the file for a new import. Everything runs in one transaction, so a refused import leaves nothing behind. The upload route and screen are step 25.

- **Step 25 (TEIF upload):** "Importer des factures" (`/ecritures/import`): drop one or more XML files; each gets a card with the supplier (known or new), matricule, invoice number and date, HT/TVA/timbre/TTC, the proposed expense account (changeable, with "always use this account for this supplier"), the review notes in plain French, and the generated entry on demand (built in the browser with the same domain code). Actions: create the draft, post, or remove. API: `POST /imports/teif` (multipart, one `.xml` file, 2 MB, else 413/415) stores the file as pending and returns the preview without creating anything; `POST /imports/:id/confirm` creates the supplier if new, optionally remembers the account, creates the draft and can post it; `DELETE /imports/:id` removes a pending file; `GET /imports` lists recent imports; `GET /imports/:id/file` downloads the original. Entries now expose `sourceType` and `importId`: imported entries show "Facture importée depuis El Fatoora" with a link to the original XML.
- Deviation from the test spec (I-025-01): `source_ref` stays the invoice number (it drives duplicate detection across typed and imported invoices); the link to the import is `imports.entry_id`.
- Fixes from the step 24 screenshots: tax codes (TVA19, TVA0…) now show on each line of a draft and of a posted entry; opening a draft no longer moves the cursor to its last line (only a line you add takes the focus).

- **Step 25 UI rework:** slim drop bar instead of a full-height zone; the company-level warning (own matricule not in the official format) shows once above the list instead of on every card; each card reads like the invoice (supplier and status, invoice number/date, MF, file on the left; TTC large with HT/FODEC/TVA/timbre on the right); notes are quiet, only "check the proposed account" is highlighted; the generated entry opens full width; account and actions share the card footer; a sticky "N factures à valider" bar offers "Tout en brouillon" and "Tout comptabiliser" (booked one after the other, in list order); booked and refused files collapse to one line. Imports now keep the supplier's name as written on the invoice (`imports.partner_name`) so the history names suppliers not created yet.

- **Step 26 (bank statements):** open question 5 answered with a real BIAT statement, which is a **PDF** (monthly "relevé de compte"), not a CSV, so the generic CSV mapper planned here is replaced by a BIAT PDF reader. `parseBiatStatement` (domain) works on positioned text: columns are located from the header words (text is assigned to the heading nearest its centre), touching text pieces are merged, wrapped labels are joined, balances are found by position (before the first operation / after the totals), and opening + operations must equal the printed closing balance or the statement is refused. The API reads the PDF with pdf.js (no eval, no fonts, 60 pages max, 5 MB). It was checked locally against the real statement; that file is never stored in the repo, and tests use made-up statements generated as PDFs with the same layout (`apps/api/test/biat-pdf.ts`, `e2e/fixtures/biat-*-synthetique.pdf`). New tables: `bank_accounts` (IBAN, currency, ledger account in class 5) and `bank_lines` (signed amount in the account's currency, status, dedupe key = date, amount, reference or label, occurrence). Upload → preview → confirm like TEIF; a first statement creates the bank account (with a shortcut to create the next free 532x sub-account); overlapping statements only add new operations; a statement that does not start at the previous closing balance is flagged. Bank lines can only change status and entry (evidence from the bank). "Banque" screen: drop bar, statement preview, account cards with balance and operations to reconcile, operations list.
- The real account is in **USD**: lines stay in their currency; converting to dinars is decided in step 27 (matching).

- **Step 27 (bank matching):** each unmatched bank line can be matched to open invoices (posted 411/401 lines not yet lettered), paired with a line of another bank account (transfer), assigned to any account (VAT split from TTC, fees default to 6278 + TVA 19 %), or ignored. Every booking is a BQ entry posted at once; "Annuler le rapprochement" reverses it and reopens the lines. Lettering lives in `letterings` / `lettering_lines` (migrations 0018/0019, RLS).
- **FX defaults (not confirmed by the user, chosen to keep going):** the rate (dinars per unit) is typed per operation and prefilled with the last rate used on that account; pairing a transfer derives the exact rate; a foreign receipt settles a dinar invoice and the difference goes to 756 (gain) or 655 (loss); a currency sale is an internal transfer, paired or through 58. Rate and dinar value are stored on the bank line.
- New system roles (16 → 20, backfilled for existing companies): EXCHANGE_GAIN 756, EXCHANGE_LOSS 655, INTERNAL_TRANSFER 58, BANK_FEES 6278 — to confirm with the accountant.

- **Step 28 (TVA / RS summary):** `buildTaxSummary` (domain) reads a month's posted lines. Bases come from class 7 (collected), class 6 (deductible) and class 2 (deductible on fixed assets) lines carrying a TVA code; tax amounts from the TVA accounts. Amounts are signed by their normal side, so a reversal cancels its entry in the same month and lowers a later month. Withholding is listed per rate and per partner, split into withheld on suppliers (to pay) and suffered from customers (a credit); stamp duty is what the sales journal collected. Lines on TVA accounts without a tax code are settlements when in OD and ignored; elsewhere they raise an `UNTAGGED_TVA` warning. A rate whose tax differs from base × rate by more than 5 millimes per entry raises `TAX_MISMATCH`.
- The credit carried forward is the `newCredit` of the latest stored month before it (`previousCreditMonth` says which; none means 0). Stored summaries live in `tax_summaries` (migrations 0020/0021, RLS, no UPDATE); a locked month returns what was stored. Saving happens on lock (step 29); unlock will delete it.
- A company starting mid-year with a TVA credit from before Compta-light has no way to enter it yet: to add with the opening balances.

- **Step 29 (declaration page and month lock):** `/declaration?mois=` shows the month's TVA collected and deductible per rate, withholding per rate and partner, and a "Prêt à déclarer" panel with copy buttons (figures copied as "380,000", no thousands separator) and the total to pay (TVA due + RS + stamp duty). `GET /tax/summary?month=&format=pdf` gives the PDF.
- Locking (`POST /periods/:id/lock`, owner or accountant) is refused while drafts are dated in the month (409 `DRAFTS_IN_PERIOD`, listed) or while an earlier month **with entries** is still open (`EARLIER_PERIOD_OPEN`): the TVA credit carries forward in order, but empty months before the company started don't need locking. It stores the summary and writes an audit event.
- Unlocking (`POST /periods/:id/unlock`) is owner only, needs a reason (5+ characters), is refused while a later month is locked (`LATER_PERIOD_LOCKED`), deletes the stored summary and audits the reason with what had been declared.
- `audit_events` (migrations 0022/0023) is created now, insert-only; step 31 adds the other events and the screen. Migration 0023 also makes posting read its period `FOR SHARE`, so a lock in progress (`FOR UPDATE`) can't race a post into the same month.
- The entries list opens on drafts with `?statut=brouillon`.

- **Step 30 (members and invitations):** `/membres` lists who has access. The owner creates an invitation (email + role, accountant by default) and gets a one-time link `WEB_ORIGIN/invitation/<token>`, shown once: only the token's SHA-256 is stored (`invitations`, migrations 0024/0025, system path only, no grant to `app_user`). Links last 7 days; inviting the same email again replaces the link; the owner can cancel a pending one. No email is sent in the MVP.
- Accepting (`/invitation/:token`, public, rate limited): a new person sets a name and a password (sign-up rules); someone with an account confirms with its password and gains the company. The token is claimed in the same transaction (a double submit gets 410). The person is signed in to the inviting company.
- `requireRole('owner')` guards inviting, cancelling, removing members and unlocking a month. Removing a member also ends their sessions on that company. An owner can't remove themselves.
- `POST /auth/switch` moves the session to another company of the user (new session, old one deleted); the user menu lists the companies when there are several, and the client resets its cache on switch.
- Audit events: `invitation.create`, `invitation.revoke`, `member.join`, `member.remove`.
- The dashboard's "Inviter votre expert-comptable" step is now live and ticks once a second member exists.

- **Step 31 (audit log):** `recordAudit` (`apps/api/src/audit.ts`) writes every event in the caller's transaction. `postEntry` records `entry.post` or `entry.reverse` for every path (manual posting, quick entry, TEIF confirm-and-post, bank matching, unmatching), with number, date, journal, label and source. Also recorded: `entry.delete` (draft), `import.confirm` (TEIF and bank, with file, document or statement figures) and `import.discard`, plus the lock, unlock and member events from steps 29–30.
- `GET /audit-events?family=entry|import|period|member&before=<id>&limit=` lists newest first with the actor's name; paging is keyset on (created_at, id) compared in SQL, since events of one transaction share a timestamp. Owner and accountant both see it. `/historique` shows it as a day-by-day timeline with links to entries and months, filters and "load older".
- Fixed on the way: a draft with a group (non-postable) account returned a 500 from the database trigger; the API now answers 400 `ACCOUNT_NOT_POSTABLE` naming the line.

- **Step 32 (month-end golden test):** `e2e/tests/month-end.spec.ts` runs January 2027 of a made-up company end to end: sign-up and fiscal year in the UI, bank balance brought forward (OD), two sales by quick entry (19 % and 7 %), fees with RS honoraires 3 %, the garage's El Fatoora invoice (the i20 case), the BIAT statement imported and its three operations matched (customer payment, supplier payment, fees with TVA), trial balance (balanced; 5321 = statement closing 31 787,200), then the declaration checked on screen and field by field against `e2e/fixtures/month-end/expected.json` (TVA credit 10 852,699, RS 28,560, stamp 2,000, total 30,560), lock, and a sale dated in January refused. The dataset, its README with the hand calculation, and the generator (`apps/api/test/make-month-end-fixtures.ts`) are in the repo; nothing in it is real.
- The test-only `/__test/tenants` route now starts the session itself: logging in for every e2e test hit the login rate limit (10/min) once the suite grew past ten tests in a minute.
- pdfmake now also denies local file access (only the four standard Helvetica names pass), on top of the URL ban.

## Known issues or follow-ups

- Other banks (or BIAT's CSV/Excel exports, if used) will need their own reader; the generic CSV mapper from the plan is postponed.

- Imported credit notes (avoirs) and RS recorded at payment rather than on the invoice are not handled yet.

- The company's own matricule fiscal at sign-up is still free text; tightening it to the same rules needs a migration of existing values.

- No year-end closing entries yet (résultat, à-nouveaux): the result of a closed year is not carried into class 1. Planned with year-end work after the MVP.

- The entries list has no period filter or paging yet; it will need them once a company has a few hundred entries a month (planned with the ledger queries in step 17).

- **Open question 2:** the NC 01 draft chart is seeded, but the accountant still has to confirm the "Comptes clés" (shared sheet). Changing a default later is a settings change per company.
- Open questions 3 and 4 were answered by research (to confirm with the accountant and with real invoices); open question 5 was answered with a real BIAT PDF statement (USD account).

## Test results

Unit + integration + web: 314 passed. E2E: 11 passed (+ 23 screenshot runs) (screenshot helpers skipped unless `SCREENSHOTS=1`).
