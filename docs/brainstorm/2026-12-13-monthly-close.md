# Brainstorm: monthly close for the owner (upload the month's documents, get the tax figures)

## Goal

Each month the gérant drops the month's documents in one place and gets the tax figures for that month, with nothing left to guess:

1. purchase invoices (achats),
2. sales invoices (ventes),
3. retenue à la source (RS) certificates,
4. the bank statement of the month.

From these the app shows, in plain sentences: the TVA of the month, the RS to pay over, the stamp duty, and, on top of the year so far, the acompte and the corporate tax (IS) estimate. It also shows the date it is due and what is still missing to be sure of the figure.

Decisions already made by the user (2026-12-13):

- The bank statement is **stored as proof only**: attached to its month, never read, never turned into entries.
- The taxes to compute are **TVA of the month, retenue à la source, acompte and IS estimate**. TCL and FODEC are out.

## Context from the codebase

Most of the tax engine exists. What is missing is the month as a unit and two document types.

**Already there**

- `monthTaxSummary` (`apps/api/src/modules/tax/summary.ts`, `packages/domain/src/taxSummary.ts`): TVA collected, deductible, previous credit, net due, RS withheld by us (per partner), stamp duty. It reads posted entries only.
- `forecast.ts` (`apps/api/src/modules/owner/`): year-end IS forecast, instalments paid, `rsSuffered` (RS withheld from us by customers), `monthlyToPay` for the month being declared, with the `explainForecast` sentences on the Impôts page.
- Documents inbox: kinds `receipt`, `teif_purchase`, `teif_sale` (`DOCUMENT_KINDS`, `schemas/documents.ts`); AI reading with the one-tap proposal card; `missing.ts` lists purchases and bank payments with no document in a period.
- `bank_lines` and a bank import already exist (`db/schema/bank.ts`, `imports.ts`).
- Deadlines (`packages/domain/src/deadlines.ts`): monthly return, IS return, IS instalments (28 June, 28 Sept, 28 Dec), CNSS.
- Period locking exists (`modules/periods/lock.ts`).
- RS is already captured at entry time: `rsCode` on templates (`templates.ts`) computes the withholding on a purchase or sale.

**Gaps**

1. No document kind for an **RS certificate** and none for a **bank statement**. A document today justifies an entry or a bank line; a statement justifies neither, it belongs to a month.
2. RS suffered is whatever the owner typed on the sale. Nothing compares it with the certificate the customer must give. A missing or different certificate is invisible, and RS suffered is a credit against the IS, so an error costs money.
3. No "month" view. The owner sees the inbox, the Impôts forecast and Mon comptable, but no answer to "is March complete, and what do I owe for it?".
4. **Deadline is wrong for some companies.** The app uses the 28th for every company. The DGI calendar has the 28th (carried to the next working day when it falls on a Sunday or holiday) for legal entities **not** in the remote declaration system, and an earlier date, around the 20th, for those who are (e.g. 20 April and 21 September 2026 in the DGI notices). The company profile has no such flag.
5. Upload alone computes nothing: the tax figures come from **posted** entries. So "upload then calculate" really means upload, read, confirm (one tap), then the month figures move. The month view has to show that chain, not hide it.
6. A foreign-currency sale (the ClearCompany USD invoice) has no dinar amount until the owner types one, so it is missing from TVA base and turnover until then. The BCT-rate decision is still open and now blocks a clean close.

## Outside research

- DGI monthly calendar 2026: 15th for individuals; 20th (21st when the 20th is not a working day) for legal entities in remote declaration; 28th for the others; Sunday and holiday carry-over to the next working day with no penalty. The monthly return covers TVA, RS, stamp and the other monthly taxes. Sources: allafrica.com/stories/202604270838, /202603310704, tunisienumerique.com September 2026 calendar, managers.tn 27 Aug 2026.
- New RS in 2026 that may show up on certificates: 2 DT per day on car rentals (LF 2026 art. 20), 3 % on sellers via online platforms (since 2025), and a 1 % contribution for a disability fund withheld monthly by a listed set of bodies (art. 32). The tax-code table must not hard-code a closed list of RS types.
- One summary (PwC, "Other taxes") says the Finance Law 2026 changed a VAT rate. The rates in `tax.ts` must be checked against LF 2026 before the monthly figure is shown as reliable. I did not confirm the detail.
- Bank statements hold third-party personal data. Same rule as for receipts: private storage, no AI reading, no example in the repo (synthetic fixtures only).

## Options

### Option A: Month folder and checklist

- A "Mois" page per month with four slots (achats, ventes, certificats RS, relevé bancaire), each showing what is attached and what is missing.
- Two new document kinds: `rs_certificate` (attached to a month, free fields) and `bank_statement` (attached to a month, file only).
- The month figures reuse `monthTaxSummary` and the forecast sentences. A "month ready" badge when the inbox is empty for that month and the statement is attached.
- Deadline unchanged (28th), with the remote-declaration flag left for later.
- Pros: small, nothing new to get wrong. Cons: RS certificates are just files, so the RS credit stays unchecked and the deadline can still be wrong.
- Effort: S to M.

### Option B: Month close with certificate reading and checks

Option A plus:

- AI reading of RS certificates (payer name and MF, date, base, rate, amount withheld), opt-in under the existing consent, one-tap confirmation like receipts.
- Matching: each certificate is matched with the RS suffered booked on a sale (same customer, same month, same amount). The month page flags "certificat manquant" for RS booked without certificate, and "écart" when amounts differ. RS you withheld from suppliers shows the certificate you owe them, as a PDF to send (a later step if too big).
- Remote-declaration flag on the company profile, so the deadline is the right one, with the Sunday and holiday carry-over.
- "Clôturer le mois": locks the period using the existing lock, only when the checklist is complete or the owner accepts the listed gaps.
- Month sentences: "TVA à payer pour novembre : X DT, à déposer avant le 21 décembre." with the acompte and IS lines taken from the existing forecast.
- Pros: closes the real risks (lost RS credit, wrong deadline, unlocked month). Cons: matching rules need care; one more AI schema to evaluate on real certificates (kept outside the repo).
- Effort: M to L.

### Option C: B plus dinar conversion for foreign invoices

- Fetch or ask for the BCT rate of the invoice date, fill the dinar total, and keep the rate on the document.
- Pros: a USD sale no longer blocks a month. Cons: a rate source to maintain, and a wrong rate changes the TVA base and turnover. Needs its own decision and tests; it also touches the entry and audit model.
- Effort: L. Can stay a separate follow-up.

## Risks

- A tax figure shown from incomplete data looks authoritative. Every month figure carries its "based on N documents, M missing" line, and the month stays "not ready" while the inbox has items.
- Certificate matching false positives (two customers with a similar amount): never auto-link, always propose and let the owner confirm.
- The deadline rule is a legal rule: keep it as a data table with its source, as `deadlines.ts` already does, and tell the owner to confirm the remote-declaration status.
- Privacy of statements and certificates: same private storage as receipts; no AI on statements; the AI-reading consent text must list certificates.
- Scope growth: parsing the bank statement is tempting and explicitly out.

## Open questions

1. Is the company in the remote declaration system (télédéclaration)? It decides 28th or about 20th. Default when unknown?
2. Certificates **received** from customers (RS suffered) only, or also the ones the app should help **produce** for suppliers?
3. Should "Clôturer le mois" lock the period, or only mark it ready? Locking is hard to undo.
4. Foreign-currency invoices: ask for the rate (Option B) or fetch the BCT rate (Option C)?
5. One statement per month per bank account, or several files per month?

## Recommendation (tentative)

Option B, built in this order: the two document kinds and the month page (the Option A part) first, then certificate reading and matching, then the deadline flag and the close. Leave the BCT rate (Option C) as its own change, but keep the "dinar amount missing" case visible on the month page so it cannot be forgotten. The user makes the final call.
