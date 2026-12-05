# Brainstorm: improving the Compta-light platform

_2026-12-05. Scope chosen by the user: missing features, UX and speed of daily work, go-to-market readiness (not ops). Audience: the owner and the accountant equally._

## Goal

Turn the accounting MVP (plus the invoice preview) into a product a Tunisian SARL/SUARL owner and their accountant would use every week and pay for: fewer things done outside the app, less time per routine task, and the basics needed to sign up real customers.

## Context from the codebase

**What exists:** chart of accounts (SCE), fiscal years with monthly locking in order, journals and immutable posting/reversal, quick entry of sale/purchase invoices (TVA, timbre, RS) with a live invoice preview, partners, El Fatoora TEIF import, BIAT PDF bank import and matching, a thorough monthly TVA/RS summary with PDF and lock, balance / grand livre / journals with CSV and PDF, members (owner and accountant) with invitation links, audit history, command bar (Ctrl K).

**Gaps found** (file evidence in the explorer report):

| Area                               | State   | Notes                                                                                                                                |
| ---------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Issuing sales invoices             | Missing | Sales are only recorded; numbers are typed by hand; no PDF or sending; preview is labelled "Aperçu de contrôle"                      |
| Receivables and payables follow-up | Partial | Lettering only as a side effect of bank matching; no balances or ageing on `/tiers`; no due dates; no reminders                      |
| Bank                               | Partial | BIAT PDF only; no CSV/other banks; no rules; each line matched by hand; no cash (caisse) screen                                      |
| Monthly declaration                | Strong  | Missing: credit notes, RS at payment, opening TVA credit, other deadlines, filing exports                                            |
| Year-end                           | Missing | No closing, no à-nouveaux (opening balances are typed as an OD entry), no bilan or état de résultat                                  |
| Receipts and attachments           | Missing | Only TEIF XML and bank PDFs are stored                                                                                               |
| Accountant with several clients    | Partial | Users can switch companies, but sign-up refuses an existing email (no second company) and there is no cross-client view              |
| Dashboard after setup              | Thin    | Checklist and TVA countdown only; no figures, no to-do list                                                                          |
| Account basics                     | Missing | No password reset, no email verification, no email at all (invitation links are copied by hand), no company settings (address, logo) |
| Go-to-market                       | Missing | No landing page, legal pages (CGU, privacy, INPDP), pricing or billing; French only; no user help                                    |
| Jargon for owners                  | Present | Débit/Crédit, extourner, lettrage, system accounts, class-6 account choice on every line                                             |

**Patterns to follow:** Money in millimes (lint rule bans `number`), every tenant query through `tenantTx` with RLS on new tables, Zod schemas in `packages/domain`, immutable ledger plus the declared-month rule, `recordAudit` in the same transaction, French errors with codes, `docs/design.md` tokens and rules, tests first with IDs per step.

## Outside research

- **Competitors.** Local tools (Swiver, Iberis, Billown, TEIF Manager, Fatoora.tn) all lead with **issuing e-invoices**, not with bookkeeping; Iberis adds reminders and cash visibility. Swiver obtained ANCE homologation in Sept 2026 (signing with the ANCE key SMEs already own for CNSS). Odoo has a Tunisian localization, with El Fatoora via paid third-party modules (TEIF 1.8.8, XAdES, TTN SOAP). French references: Pennylane (14–29 €/month, sold through accounting firms, rules + AI on bank lines, "missing receipt" requests), Tiime (free, tied to its bank). Sources: [Noqta comparison 2026](https://www.noqta.tn/en/blog/logiciels-facturation-electronique-tunisie-comparatif-2026), [La Presse on Swiver](https://www.lapresse.tn/2026/09/17/swiver-obtient-lhomologation-de-lance-la-facturation-electronique-devient-enfin-simple-pour-les-entreprises-tunisiennes/), [Odoo El Fatoora module](https://apps.odoo.com/apps/modules/19.0/merkago_tn_elfatoora).
- **Regulation (moving target).** Finance Law 2026 art. 53 extended e-invoicing to all VAT-registered service providers, but Parliament suspended its entry into force in April 2026; a phase-in by turnover (20 M DT first, in 2027) is discussed. Whether Finance Law 2027 fixed the schedule is **not verified**. Penalties exist for gaps in invoice numbering (50–1,000 DT) and missing mentions. Sources: [Tuniscope](https://www.tuniscope.com/article/421017/business/economie/facturation-electronique-en-tunisie-qui-est-concerne-et-que-change-la-loi-de-finances-2026-543610), [AllAfrica](https://fr.allafrica.com/stories/202604040003.html), [Tuniscope, penalties](https://www.tuniscope.com/article/440591/economie/business/facturation-electronique-283611).
- **TEJ.** All RS certificates now go through the TEJ platform as XML (official XSD), with live status since Sept 2026. No competitor was found pitching TEJ XML generation. Source: [La Presse](https://www.lapresse.tn/2026/09/08/fiscalite-ce-qui-change-sur-la-plateforme-tej-des-septembre-2026/).
- **Deadlines.** Monthly declaration by the 28th (20th for e-filers); IS return 25 March (25 June if audited); financial statements to the RNE by 31 July, online only, 25 DT/month late; CNSS quarterly (exact deadline not verified). Sources: [PwC](https://taxsummaries.pwc.com/Tunisia/Corporate/Tax-administration), [TunisieNumérique](https://www.tunisienumerique.com/tunisie-le-rne-fixe-au-31-juillet-2026-la-date-limite-de-depot-des-etats-financiers-2025/).
- **What users want.** Owners: cash and late payments (FTAPME reports months of delays), knowing what VAT and RS they will owe. Accountants: collecting documents from clients is the biggest time sink; multi-file view; automation (Pennylane claims rules + AI pre-fill ~80% of bank lines). 87 % of Tunisian enterprises have no employees, so payroll is secondary.
- **Go-to-market.** Local entry prices are "tens of dinars a month"; French tools sell through accounting firms. Personal data transfers abroad need INPDP authorization (law 2004-63), so hosting in Tunisia is a selling point ([DLA Piper](https://www.dlapiperdataprotection.com/?t=law&c=TN)). Local gateways (Konnect, Flouci, Paymee, ClicToPay, ~1.5–2.5 %) may not support recurring card billing: plan annual prepay, payment links or bank transfer (weak sources, to confirm).

**Conflicts between the reports:** the researcher's top idea is outbound El Fatoora, but the explorer shows the app cannot yet issue a plain numbered sales invoice, and the regulatory schedule for SMEs is suspended. Issuing invoices has to come first; signing and TTN submission are a later step, after getting the official TTN specification and sandbox (sources disagree on SOAP vs REST).

## Options

### Option A: Issue sales invoices and follow up payments

- **How it works:** a real sales invoice document: gap-free numbering per year, company profile (address, logo, bank details), quantity and unit price, due date, PDF generated by the server, "send" by email or link, credit notes. Then receivables: open items per client from lettering, ageing, a manual lettering screen, payment reminders. Designed so outbound TEIF can be added later (same data model, 3-decimal amounts, strict MF).
- **Pros:** the owner's first need (cash, unpaid invoices) and the market's buying trigger; uses the invoice view already built; avoids the numbering penalty; prepares El Fatoora.
- **Cons:** needs email sending and server PDF; overlaps with dedicated invoicing tools; outbound El Fatoora itself stays out until the TTN spec is confirmed.
- **Effort:** L (M for invoices + PDF, M for receivables and reminders).

### Option B: "À traiter" inbox and automation for daily work

- **How it works:** one to-do list per month on the dashboard: drafts, unmatched bank lines, TEIF files not booked, entries without tax codes, what blocks the month lock, the next deadline. Bank and counterparty rules ("STEG → 6061, TVA 19 %") learned from past matches, with bulk validation; generic CSV bank import; attachments (photo or PDF of a receipt on an entry, "missing receipt" requests from the accountant to the owner). Dashboard figures: cash, receivables, VAT and RS to pay this month. Plainer words for owners where it helps.
- **Pros:** helps both users every day; builds on bank matching, the declaration and the audit trail; low regulatory risk; visible quickly.
- **Cons:** rules need care to stay explainable; attachments need file storage and size limits.
- **Effort:** M.

### Option C: Accountant portal and launch basics

- **How it works:** an accountant can create or join several companies and sees one list of client files with their status (month locked, TVA done, items to do, missing receipts). Launch basics: email sending (invitations, password reset, email verification), company settings, a landing page with pricing, legal pages (CGU, privacy, INPDP declaration), a trust page (hosting, audit trail, locking), billing by annual prepay and payment links.
- **Pros:** opens the accountant-led channel that worked for Pennylane and Tiime; removes the blockers to real sign-ups (no password reset or email today).
- **Cons:** little new value for the owner; pricing and hosting decisions are needed first; billing integration with local gateways is uncertain.
- **Effort:** M–L.

### Option D: Compliance pack (deadlines, TEJ, year-end)

- **How it works:** a compliance calendar (monthly declaration, RS, CNSS quarters, IS, RNE 31 July) with reminders; RS certificates exported as TEJ XML from purchases; opening balances and opening TVA credit; year-end closing with à-nouveaux; bilan and état de résultat in the SCE format.
- **Pros:** saves the accountant real time; TEJ XML looks unserved; year-end is required before anyone uses the app for a full year.
- **Cons:** needs the official TEJ XSD and SCE statement models checked with an accountant; year-end touches the ledger invariants.
- **Effort:** L.

## Risks

- **Regulation:** e-invoicing dates for SMEs are uncertain; do not market an obligation without checking the adopted Finance Law 2027.
- **TTN and TEJ technical specs** differ between sources; get the official ones before building exports or submission.
- **Scope creep:** each option is several ship flows; it should be split into features of 1–2 weeks each.
- **Data protection:** hosting abroad without INPDP authorization is a legal exposure once real customers sign up.
- **Onboarding quality:** a badly set-up chart or opening balance poisons months of data (Pennylane's lesson).

## Open questions

1. Is the first paying customer the owner (sales invoicing) or an accounting firm (portal)? This decides between A and C.
2. Hosting: Tunisia or EU with INPDP authorization?
3. Pricing hypothesis: free or cheap owner tier plus a paid per-file accountant plan?
4. Is there a real El Fatoora file and an accountant available to check TEIF, TEJ and SCE statements?
5. Which bank comes after BIAT, or is a generic CSV enough?

## Recommendation (tentative)

**Start with Option B, then A, with three launch basics from C pulled forward.**

- B makes the product useful every day for both users with the data already in the app, carries the least regulatory risk, and fits in one or two ship flows (inbox and dashboard first, then rules and attachments).
- A is the owner's main reason to pay, and should follow straight after, with outbound El Fatoora as a later feature once the TTN spec is confirmed.
- From C, do **email sending, password reset and company settings** early regardless of the option, because they block any real user and A needs them anyway. The accountant portal and billing wait for the pricing and hosting decisions.
- D is important but best done once an accountant has reviewed the chart and statements; the compliance calendar alone is small and could ride along with B's inbox.

The user makes the final call.
