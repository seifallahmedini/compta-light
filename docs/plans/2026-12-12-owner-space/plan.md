# Plan: owner space, first slice

## Goal

Give the gérant of a small company a plain-language space in Compta-light where they can:

1. drop every invoice or receipt in one place (PDF, photo, El Fatoora XML for purchases and sales) and confirm it in one step;
2. see which expenses and bank payments still lack a document;
3. see how much tax is coming by year-end, how much to set aside now, and the next dates;
4. bring in their accountant and hand over the year's file in one download.

The accountant keeps working in the same ledger: every owner action produces normal entries, attachments and audit events.

## Chosen approach

Brainstorm `docs/brainstorm/2026-12-12-owner-space.md`, Option A delivered as Option C first (user: "Go ahead with the recommendation"). One codebase and one database; an owner navigation under `/gerant/*` that reuses the existing APIs (quick entry, TEIF import, bank, members, firm link, reports) and adds three new pieces: documents, a year-end tax forecast and an accountant pack.

## Scope

- **Owner navigation.** Owners land on the owner space; four sections: Accueil (existing dashboard), Documents, Impôts, Mon comptable. A "Vue comptable" switch in the user menu shows the full accountant navigation; the choice is remembered per user and browser. Accountants never see the owner space by default but can open it.
- **Documents.**
  - New `documents` table: the file as received, its type, status (`inbox`, `linked`, `discarded`) and the entry or bank line it justifies.
  - Upload of PDF, JPG, PNG, HEIC-as-JPG from the phone camera, and XML; 10 MB maximum; duplicates refused by file hash.
  - El Fatoora XML is detected and routed to the existing TEIF preview. Purchases as today; **sales TEIF** is added (the company is the seller), producing a sale quick entry.
  - PDF with a text layer: suggestions (date, supplier MF, totals) read from the text with the existing pdf.js helper, shown as pre-filled fields. A photo gives no suggestions. Nothing is posted without the owner's confirmation.
  - Confirm: a short form in plain words (who, date, amount TTC, TVA rate, what it was for) that builds the same quick entry as `/ecritures/facture`; or "Joindre à une écriture existante".
  - Missing documents: posted purchase entries and bank debit lines of the year with no document, newest first, each with "Ajouter le justificatif".
- **Impôts (year-end forecast).**
  - Year to date from the ledger: turnover HT and TTC, result (classes 7 minus 6), RS suffered (RS_RECEIVABLE), instalments paid (new role IS_INSTALMENTS).
  - Projection to 31 December in proportion to elapsed days, with a switch "Sans projection" to show the year as it stands.
  - IS at the dated rate, minimum tax, the higher of the two is due; CSS; minus RS suffered and instalments; the balance for 25 March.
  - Instalments: three dates (28 June, 28 September, 28 December), 30% each of last year's IS, entered once by the owner; not due in the first year.
  - One headline figure: **"À mettre de côté"** = instalments still due this year + the forecast balance + TVA of the month being declared (already computed by the dashboard).
  - Every rate shows its source and validity date, and the page says plainly that the figure is an estimate to check with the accountant.
  - Instalment dates added to the deadline rules, so they also show on the dashboard.
- **Mon comptable.**
  - Shows who the accountant is (a member with the accountant role, or the linked firm), or how to invite one (existing invitation flow).
  - "Télécharger le dossier de l'année": a zip with every document of the year (named date, partner, amount), plus the trial balance, general ledger and journals as CSV, and a `lisez-moi.txt` listing the contents and missing documents.
- **Audit.** New actions `document.uploaded`, `document.linked`, `document.discarded`, `pack.downloaded`.

## Out of scope

- Issuing invoices through TTN (needs the owner's certificate and subscription), and PDF-only sales invoicing.
- TEJ: importing received certificates and producing the `DeclarationsRS` XML (next slice).
- OCR of photos, email forwarding, a native mobile app.
- Salary vs dividend comparison, IRPP, TCL, TFP/FOPROLOS (next slice).
- Requests from the accountant for a specific document, notifications, email.
- Treasury forecast, cash (caisse) screen, banks other than BIAT.
- Credit notes in TEIF (unchanged: still entered by hand).

## Decisions

- **D1 One app, owner navigation by role.** `me.role === 'owner'` picks the owner navigation; a user preference (`localStorage`, `ownerView: boolean`) overrides it. No new auth or tenant concept.
- **D2 Files in Postgres** (`bytea`, like `imports`), 10 MB per file. Acceptable for one company's receipts; object storage is a later decision recorded as a follow-up. `imports` stays as it is for bank statements; a TEIF dropped in Documents still creates its `imports` row through the existing service and the document points to it.
- **D3 A document justifies one entry or one bank line.** Columns `entry_id` and `bank_line_id`, both nullable, at most one set. One entry may have several documents.
- **D4 Locked months.** Linking a document to an entry in a locked month is allowed (the entry itself does not change); creating an entry in a locked month is refused as today.
- **D5 Tax rules as dated data** in `packages/domain/src/yearEndTax.ts`: `IS_RATE` 20%, `MINIMUM_TAX` 0.2% of local turnover TTC with a 500 TND floor, `CSS` 3% with a 400 TND floor, `INSTALMENT_SHARE` 30%, with source and `validFrom`. Changing a law means adding a row.
- **D6 Ledger first.** RS suffered and instalments paid come from the ledger, not from figures typed in the forecast. New system account role `IS_INSTALMENTS`, mapped for every company to account 4342 "Acomptes provisionnels" (created by the migration when the company's chart has no such account). The only typed input is last year's IS, stored on the fiscal year (`fiscal_years.previous_is`, nullable; empty means "first year").
- **D7 Projection** is linear on elapsed days of the fiscal year, for turnover and result; with fewer than 30 days elapsed the page shows the year as it stands and says why.
- **D8 Zip** built in memory with `fflate` (small, no dependencies), streamed as `application/zip`. Owner and accountant can download; the action is audited.
- **D9 Copy.** No débit/crédit in the owner space: "Dépense", "Vente", "Payé", "À payer", "Justificatif". French only, in `i18n/fr.ts` under `owner`.
- **D10 Design.** Follows `docs/design.md` (Clear ledger, unslop rules). The forecast's headline uses the existing figure style; the deadline coral stays reserved for dates.

## Risks and mitigations

- **Wrong tax figures.** Rates as dated rows with sources; "Estimation" label and a note to check with the accountant; unit tests on worked examples; the accountant reviews the rule table before this ships to other users (open question 6).
- **Large files in Postgres.** 10 MB cap, one file per request, JPEG photos from the phone are usually under 3 MB; size per company shown in the pack; follow-up to move to object storage.
- **Sales TEIF misread.** Same checks as purchases (seller MF must be the company's, totals must agree), review notes shown before posting.
- **Owner shortcuts hide accounting choices.** The confirm form still picks an expense account (partner default, else DEFAULT_EXPENSE) and the review notes tell the accountant; entries are normal and reversible.
- **Pack too big for memory.** Year of one small company: hundreds of files, tens of MB; refuse above 200 MB with a clear message and a follow-up to stream.

## Open questions

Carried from the brainstorm; the plan assumes the default in brackets.

1. First for your own company or for other gérants too? [Own company first; copy and onboarding stay generic.]
2. Are you enrolled in El Fatoora, and can you share sample TEIF files you issued and TEJ certificates you received (kept out of the repo)? [Synthetic fixtures built from the TEIF 1.8.7 structure.]
3. Do you withhold RS yourself? [Not needed in this slice; TEJ comes next.]
4. Will your accountant work inside Compta-light? [Both: live access and the zip pack.]
5. Phone capture from day one? [Web upload with `capture` on phones, no native app.]
6. New: who confirms the year-end rule table (IS 20%, minimum tax 0.2% TTC floor 500, CSS 3% floor 400, instalments 30% on 28 June/Sept/Dec)? [Your accountant, before showing it to anyone else.]
7. New: should "À mettre de côté" include this month's TVA, or only year-end taxes? [Include it, shown as its own line.]
