# Brainstorm: an owner space for invoices, taxes and the accountant

## Goal

Give the gérant of a small company (first user: a one-person IT services SUARL in Tunis) one simple place to:

- create or upload invoices, sales and purchases, including a photo or PDF of a receipt;
- import El Fatoora (TEIF) e-invoices and TEJ withholding certificates;
- see, at any time, how much tax is coming by year-end and how much to set aside;
- keep finances (bank, cash, what is owed) under control without accounting jargon;
- share the whole file with the accountant without exports by hand.

The owner should never have to think in débit/crédit. Compta-light keeps doing the bookkeeping underneath, so the accountant still works in the real ledger.

"Another application based on this one" is read here as a second experience on the same codebase and data, not a fork. Option B discusses a separate app.

## Context from the codebase

Already there and reusable:

- **Recording invoices.** Quick entry for sale and purchase (`packages/domain/src/templates.ts`, `apps/web/src/pages/entries/QuickEntryPage.tsx`) turns HT lines, tax code, stamp duty and RS into a balanced entry. An invoice preview exists (`packages/domain/src/invoiceView.ts`, `components/invoice/InvoiceDocument.tsx`), printed through the browser.
- **El Fatoora import.** TEIF parsing (`packages/domain/src/teif/`) and `POST /imports/teif` work for purchases only. Duplicates are caught by hash and by supplier MF + number.
- **Monthly TVA and RS.** `buildTaxSummary` (`packages/domain/src/taxSummary.ts`), the declaration page, a PDF and month locking. RS rates are data with validity dates.
- **Bank.** BIAT PDF statements with continuity checks, and matching suggestions with lettering (`packages/domain/src/bank/`).
- **Dashboard.** To-do, figures and deadlines (`packages/domain/src/deadlines.ts`: monthly return, IS return, RNE, CNSS).
- **Sharing.** Owner and accountant roles, invitations, and the firm layer (a firm links the company; ending the link removes staff access). History records every action.
- **Stored files.** Only `imports` (bytea, kind `teif | bank`).

Missing for this idea:

1. A general attachments store (receipt photos and PDFs linked to entries), and a "missing receipt" status.
2. Sales TEIF import (today TEIF is purchases only), and sales invoice numbering without gaps.
3. TEJ: import of certificates received (credit against IS) and the `DeclarationsRS` XML for RS the company withholds.
4. Year-end taxes: IS, minimum tax, CSS, acomptes provisionnels, RS credit. Nothing exists. Acompte deadlines are not in `deadlines.ts`.
5. An owner navigation. `NAV` in `layout/Shell.tsx` is the same for every role; the dashboard talks the accountant's language.
6. A share pack for the accountant (documents zip + CSV) and requests for missing documents.
7. Bank CSV and banks other than BIAT; a cash (caisse) screen.

Patterns to follow: `Money` in bigint millimes, tax rates as dated rows, Zod schemas in `packages/domain/src/schemas`, `withTenant` and RLS on every new table, immutable ledger, audit in the same transaction, French copy in `i18n/fr.ts`, design rules in `docs/design.md`.

## Outside research

The rules changed a lot in 2026; points to confirm with an accountant are marked.

- **El Fatoora is now mandatory for service providers** from 1 Jan 2026 (LF 2026, art. 53; Note commune 2/2026). An IT services SUARL is in scope. A provider who has applied to TTN may keep issuing paper invoices until enrolment ends; without proof of an application the fine is 100–500 TND per invoice, capped at 50,000 TND. ([KPMG](https://kpmg.com/kpmg-us/content/dam/kpmg/taxnewsflash/pdf/2026/03/Tax%20Newsletter%20Extension%20of%20the%20scope%20of%20electronic%20invoicing.pdf), [Deloitte](https://blog.avocats.deloitte.fr/tunisie-les-principales-mesures-de-la-loi-de-finances-pour-2026/))
  - Consequence: issuing our own PDF sales invoices is a weak target. A sales invoice has to go through TTN (qualified certificate, double signature, TTN reference, QR seal; 0.190 TND per invoice + 10 TND/month). The app should **import the TEIF of invoices issued on El Fatoora**, and issue through the TTN API later.
  - TEIF 1.8.7 holds parties with MF, lines, VAT breakdown, totals in 3 decimals and the TTN reference, so imports need no OCR. No public channel to fetch received invoices was found: plan for uploads. ([noqta TEIF](https://www.noqta.tn/tutorials/format-teif-specifications-techniques-tunisie-2026))
- **TEJ is mandatory for withholding certificates** since 1 Jan 2026, due by the end of the month after payment; missing it costs 30% of the RS (min 50 TND per certificate). Input XML is `DeclarationsRS` (spec CCT-RS-V2, amounts in millimes, operation codes, XSD updated Sept 2026). Certificates received from clients appear in the company's TEJ space, downloadable as PDF; no XML export was found. Since Sept 2026 TEJ allows delegating access, which suits an accountant. ([WMC](https://www.webmanagercenter.com/2026/01/25/560572/plateforme-tej-tunisie-mode-demploi-guide-pratique-2026/), [noqta TEJ](https://noqta.tn/en/blog/retenue-source-tej-guide-fichier-xml))
- **Year-end taxes for a SUARL** ([PwC](https://taxsummaries.pwc.com/tunisia/corporate/taxes-on-corporate-income), [PwC admin](https://taxsummaries.pwc.com/tunisia/corporate/tax-administration), [Deloitte LF2026](https://blog.avocats.deloitte.fr/tunisie-les-principales-mesures-de-la-loi-de-finances-pour-2026/)):
  - IS 20% (to confirm: no reduced rate for small companies).
  - Minimum tax 0.2% of local turnover TTC, floor 500 TND, due when IS is lower or in a loss.
  - CSS 3%, minimum 400 TND, for 20% IS companies.
  - Acomptes: from the second year, 3 × 30% of last year's IS, on 28 June, 28 Sept, 28 Dec. RS suffered and acomptes are credited against IS; how an excess is carried or refunded is to confirm.
  - IS return by 25 March. TVA monthly by the 28th (20th for e-filers; check the DGI calendar).
  - TCL 0.2% of local turnover. Stamp duty 1 TND per invoice.
  - RS on fees paid to an IS company 3% (otherwise 10%); purchases over 1,000 TND TTC 1.5% (rates to confirm).
  - Paying the owner: IRPP scale (0% to 5k, then 15% … 40% above 70k), CNSS 17.07% + 9.68% on salary, dividends 10% final. Enough for a salary vs dividend comparison.
- **Comparable apps.** Pennylane's edge is the accountant working live in the same ledger; Tiime needs exports. Indy: photo of a receipt attached to a bank line, plus a list of missing receipts. All three show cash forecasts and a "to set aside" figure. Tunisian tools (Fatoora.tn, TEIF Manager, Iberis, Swiver…) stop at TEIF issuing: none is reported to do TEJ, receipts, accountant sharing and tax provisioning together. ([Hayot](https://hayot-expertise.fr/blog/tiime-vs-pennylane-freelance-tpe-comparatif), [Indy](https://www.indy.fr/blog/nouvelle-fonction-scanner-georges/), [noqta comparison](https://www.noqta.tn/en/blog/logiciels-facturation-electronique-tunisie-comparatif-2026))
- **Pitfalls.** OCR on Tunisian receipts is unreliable (3-decimal amounts with commas, Arabic/French, thermal tickets): prefer TEIF XML or the QR data, always ask the owner to confirm, check TTC = HT + TVA + stamp. Keep TTN/TEJ keys with the owner. Files are kept 10 years. Sharing must be explicit, revocable and logged (Organic Law 2004-63, INPDP).

## Options

### Option A: "Espace gérant" inside Compta-light (owner mode)

- **How it works.** Same app, same data. When the user is the owner (or picks it), the sidebar switches to four plain sections, under `/gerant/*`, reusing the existing APIs:
  - **Documents.** One inbox: drop a PDF or photo, a TEIF XML (purchase or sale) or a TEJ certificate. Each document becomes a ready-to-check line ("Facture Ooredoo, 119,000 TND, TVA 19 %") that the owner confirms in one step; it posts the entry behind the scenes. Bank lines without a document show as "justificatif manquant".
  - **Impôts.** A year-end simulator: turnover and result so far, projected to 31 December; IS vs minimum tax, CSS, RS already suffered, acomptes paid and due; one figure "à mettre de côté" and the next dates (TVA 28th, acomptes June/Sept/Dec, IS 25 March). A salary vs dividend comparison as a second tab.
  - **Trésorerie.** Bank balance, what clients owe, what is owed, TVA to pay this month.
  - **Mon comptable.** Invite the accountant or link their firm (exists), see what they asked for, answer with a document, and download a pack (documents zip + CSV).
- **Pros.** The accountant works live in the same ledger (the Pennylane advantage); the firm layer, TEIF, bank, TVA and deadlines are all reused; one codebase to maintain.
- **Cons.** The owner and accountant views must stay coherent; role-based navigation is new.
- **Effort.** L in total, delivered in phases.

### Option B: a separate owner app sharing the domain and API

- **How it works.** A new `apps/owner` front end (web, later mobile for receipt photos) using `packages/domain` and the same API, with its own sign-in screen and design.
- **Pros.** Freedom to design a consumer-grade experience; can go mobile-first.
- **Cons.** Two front ends to keep in step; auth, layout, invoice preview and copy duplicated; the gain over a well-made owner mode is small at this stage.
- **Effort.** L+.

### Option C: thin first slice: documents inbox + tax simulator + share

- **How it works.** The smallest useful part of A: the Documents inbox (upload PDF/photo, TEIF purchase and sale, attach to entries, missing receipts), the year-end tax simulator with "à mettre de côté" and the acompte deadlines, and the "Mon comptable" page with the pack. Owner navigation limited to these screens plus the dashboard. TEJ certificates, the salary vs dividend comparison, cash and TTN issuing come next.
- **Pros.** Answers the daily pain (where do I put this invoice, how much tax is coming) in one feature; every piece is a step towards A.
- **Cons.** The owner still meets accountant screens for the rest.
- **Effort.** M.

## Risks

- **Tax figures change every finance law.** Keep every rate and threshold as dated data (like TVA and RS today), show the source and date in the simulator, and label results as an estimate to check with the accountant.
- **Issuing invoices outside TTN is non-compliant for services in 2026.** Do not build PDF-only sales invoicing as the main path; import TEIF now, integrate the TTN API later (needs the owner's certificate and subscription).
- **OCR errors.** Never post a document without the owner's confirmation; prefer structured TEIF/QR data.
- **Storage.** Receipts as bytea in Postgres will grow; decide between Postgres and object storage before the attachments table.
- **Two audiences in one app.** Owner shortcuts must still produce normal, reviewable entries for the accountant, and respect locked months.

## Open questions

1. Is this first for your own company (TitanCore SUARL) or for selling to other gérants? It changes how much polish the first slice needs.
2. Is your company enrolled in El Fatoora (TTN) yet, and do you have sample TEIF files of invoices you issued and TEJ certificates you received? Real samples (kept out of the repo) would shape the importers.
3. Do you withhold RS yourself (paying a freelancer, rent), so the app must produce the TEJ XML, or do you only receive certificates from clients?
4. Is your accountant willing to work inside Compta-light, or does the pack (zip + CSV) need to cover an accountant using other software?
5. Do you need a phone capture flow from day one, or is upload on the web enough at first?

## Recommendation (tentative)

**Option A, delivered as Option C first.** One codebase with an owner space keeps the strongest advantage, a shared live ledger with the accountant, and reuses almost everything already built. Start with the documents inbox, the year-end tax simulator with "à mettre de côté", and the accountant page, because those are the daily pain points and nothing in the Tunisian market combines them. Then add TEJ certificates and the salary vs dividend comparison, then TTN issuing.
