# Plan: monthly close for the owner

Branch `feature/monthly-close`, stacked on `feature/owner-ai-assist`. Brief: `docs/brainstorm/2026-12-13-monthly-close.md`. Direction picked: **Option B** (user, 2026-12-13).

## Goal

Each month the gérant uploads the month's purchase invoices, sales invoices, RS (retenue à la source) certificates and bank statement, sees at a glance what is still missing, reads the month's tax figures in plain sentences with the right due date, and closes the month.

## Chosen approach

Reuse what exists and add only the month as a unit:

- The tax figures stay computed from **posted entries** by `monthTaxSummary` and the forecast. Nothing is calculated twice. A purchase or sale document still goes through read, one-tap confirm, post; the month page shows that chain and what is stuck in it.
- Two new document kinds: `rs_certificate` and `bank_statement`. Both belong to a **month**, not to an entry or a bank line.
- A confirmed RS certificate becomes a row in a new table, `rs_certificates`. It never creates a journal entry: the RS suffered is already on the sale entry. The certificate is evidence, and a pure function compares the two.
- The month checklist, the certificate matching and the month sentences are pure functions in `packages/domain` (and one in the web for the wording), tested without a database.
- "Clôturer le mois" calls the existing `lockPeriod` (drafts refused, order of months enforced, tax summary stored). The owner can already unlock with a reason.
- The deadline rule gets a `remoteDeclaration` flag (unknown / yes / no) and a weekend carry-over, kept as data with its source.

## Scope

1. Domain: certificate schema and checks; month attribution; month checklist; certificate-to-sale matching; deadline rule (20th or 28th, Saturday and Sunday carried to Monday).
2. Database: migration 0033 (two enum values, `documents.month`, table `rs_certificates` with RLS, `tenants.remote_declaration`).
3. API: upload of certificates and statements; AI reading of certificates behind the existing consent; confirm certificate; month list and month detail; close month; remote-declaration setting.
4. Web: months list and month page (four slots, figures in sentences, deadline, close dialog), certificate confirm sheet, remote-declaration question, navigation entry, a next action on Mon espace, the share pack carrying the month's certificates and statements.
5. Docs: `docs/design.md` (Month page pattern), `docs/ai-reading.md` (certificates), build notes.

## Out of scope

- Reading or parsing the bank statement in any way, bank-line matching or entries from it (decision of 2026-12-13).
- Producing RS certificates **for suppliers** (the app only receives and checks certificates it is given).
- TCL, FODEC, CNSS, the 1 % disability-fund levy and the 2 DT/day car-rental RS as dedicated flows. A certificate for any RS type is accepted as a base, a rate and an amount.
- Converting foreign-currency invoices to dinars (the BCT-rate change stays separate). Such invoices stay in the inbox and the month page lists them as "montant en dinars manquant".
- Public holidays and religious holidays in the due-date rule (only Saturday and Sunday are carried; the page keeps the "vérifiez le calendrier de la DGI" note).
- Multi-bank reconciliation, e-filing from the app, and a payment flow for the tax.

## Decisions

- **Month of a document.** Certificates and statements carry an explicit `month`, defaulting to the month of the certificate date (the statement month is chosen on upload). A receipt, purchase or sale uses the month of its read date, else the upload month.
- **Certificates need consent to be read.** Same consent, same logging, same provider as receipts; the consent text now names certificates. Without consent the owner types the four values. **Statements are never read, by any provider, even with consent.**
- **Matching never auto-links.** The pure function proposes; the owner picks the sale in the confirm sheet, and only then is `rs_certificates.entry_id` set. Two equal candidates stay ambiguous.
- **RS credit stays booked as typed.** A mismatch is flagged, never corrected by the app.
- **Close = lock** (recommendation accepted). It needs a complete checklist or an explicit "clôturer malgré tout" listing the gaps, which is written to the audit log.
- **Remote declaration unknown by default.** Unknown uses the 28th and shows a one-time question; the answer is a company setting (owner only, audited).
- **Check before building:** the VAT and RS rates in `tax.ts` are compared with the Finance Law 2026 (one source in the research claims a VAT rate changed). If a rate differs, the build stops and asks.
- **Privacy.** Statements and certificates use the same private storage and size limit as receipts. Tests use synthetic files only; no real statement or certificate enters the repo or the fixtures.

## Risks and mitigations

| Risk                                                   | Mitigation                                                                                                        |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| A month figure looks final while documents are missing | Every figure shows "d'après N documents, M à traiter"; the page says "provisoire" until the checklist is complete |
| Wrong certificate match                                | No auto-link; ambiguous candidates shown side by side; amounts compared to the millime                            |
| Wrong deadline                                         | Rule is data with a source URL and a test per case; unknown profile uses the 28th and says so                     |
| Closing a month by mistake                             | Dialog states the consequences; unlock with a reason already exists; gaps accepted are audited                    |
| AI misreads a certificate                              | `checkReading`-style checks (amount = base × rate), per-field confidence, low confidence forces the manual form   |
| Statement is sensitive                                 | No reading, no preview text in logs, private storage, no fixtures from real data                                  |
| Scope creep (statement parsing, certificate issuing)   | Listed as out of scope; follow-ups in build notes                                                                 |

## Open questions

1. **Remote declaration (télédéclaration)** status of TitanCore. Default: unknown, 28th, with the question shown once. The user can answer in the app.
2. **Several statement files in a month** (one per bank account). Default: allowed, each with an optional label.
3. **Certificates issued to suppliers.** Default: out of scope here; to be a follow-up if wanted.
4. **Holidays in the due date.** Default: weekends only, with the check-the-calendar note.
