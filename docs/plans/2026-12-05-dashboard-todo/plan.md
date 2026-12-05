# Plan: dashboard "À traiter", figures and deadlines

## Goal

Make the dashboard the place where the owner and the accountant start every session. It answers three questions without opening another page:

1. **What is left to do?** A short list of open items, each with a count and a link to the screen that fixes it.
2. **Where do we stand?** Bank, cash, money owed by clients, money owed to suppliers, and the VAT, RS and stamp duty to pay for the month being declared.
3. **What is due next?** The upcoming tax and legal deadlines, the nearest one highlighted.

Today the dashboard only shows the setup checklist and a VAT countdown, and it has nothing left to say once setup is done.

## Chosen approach

Brainstorm `docs/brainstorm/2026-12-05-platform-improvements.md`, **Option B, part 1**, approved by the user ("Go ahead", 2026-12-05). It serves both users every week. It reuses data already in the app (drafts, imports, bank lines, the monthly tax summary, the ledger), and it carries no regulatory risk.

Part 2 of Option B (bank and counterparty rules, CSV bank import, receipt attachments) is a separate feature.

## Scope

- **Domain**
  - `deadlines.ts`: tax and legal deadlines as dated data, like tax rates, plus `upcomingDeadlines(today, profile)`.
  - `todo.ts`: `buildTodo(counts)` turns raw counts into ordered, typed to-do items.
- **API**: `GET /dashboard`, one call computed in the tenant transaction. It returns:
  - `todo`: the counts behind the to-do items;
  - `declaration`: the month to declare, its status, and its warnings and blockers;
  - `figures`: account balances from posted entries up to today, plus the VAT, RS and stamp duty of the month to declare.
- **Web: Dashboard**
  - An "À traiter" card listing each open item with its count and a link. When nothing is open, an "all done" state.
  - A row of figures: Banque, Caisse, Clients (owed to us), Fournisseurs (we owe), and "À payer le 28" (TVA due + RS withheld + stamp duty), or the VAT credit when there is one.
  - A "Prochaines échéances" card that replaces the TVA card. The nearest deadline keeps the countdown and month track; the next ones are listed below.
  - The setup checklist shrinks to a one-line "Mise en place terminée" once all steps are done. It can still be expanded.
- **Deep links** that already exist:
  - `/ecritures?statut=brouillon`
  - `/ecritures/import`
  - `/banque?compte=<id>`
  - `/declaration?mois=YYYY-MM`
  - `/exercices?ouvrir=1`
  - `/plan-comptable?onglet=application`
- e2e tests and screenshots, light and dark, plus a 390 px phone width.

## Out of scope

- Bank rules, CSV bank import, attachments and "missing receipt" requests (Option B part 2).
- Client ageing, due dates, reminders (Option A).
- Email or push notifications for deadlines (no email yet).
- A company profile with settings (e-filer, audited, employees). Profile values are fixed defaults in this feature (D4).
- A multi-company view for accountants (Option C).
- Charts or history of figures over time.

## Decisions

- **D1. One endpoint.** `GET /dashboard` returns everything the page needs in one tenant transaction, so the numbers agree with each other. The existing `fiscal-years`, `entries` and `members` queries stay for the setup checklist.
- **D2. The to-do covers everything still open, not one month.** Exceptions:
  - The declaration items (drafts in that month, VAT warnings, earlier open months) are about the month to declare, and they say so ("pour novembre").
  - Drafts are counted across all months, with the declared month's drafts named separately when there are any.
- **D3. Items, in this order. An item with count 0 is not shown.**

  | Code                   | Shows when                                                                        | Link                          |
  | ---------------------- | --------------------------------------------------------------------------------- | ----------------------------- |
  | `NO_FISCAL_YEAR`       | today's year is not open                                                          | `/exercices?ouvrir=1`         |
  | `DECLARATION_BLOCKED`  | the month to declare has drafts or earlier months are still open                  | `/declaration?mois=`          |
  | `DECLARATION_WARNINGS` | `UNTAGGED_TVA` or `TAX_MISMATCH` in the month to declare                          | `/declaration?mois=`          |
  | `TEIF_PENDING`         | El Fatoora files uploaded but not booked                                          | `/ecritures/import`           |
  | `BANK_UNMATCHED`       | unmatched bank lines, per bank account                                            | `/banque?compte=`             |
  | `DRAFTS`               | draft entries                                                                     | `/ecritures?statut=brouillon` |
  | `DECLARATION_READY`    | the month to declare is open, has no blockers, and its deadline is within 10 days | `/declaration?mois=`          |

- **D4. Deadlines are dated data in the domain, with a source for each rule.**
  - **Monthly declaration:** the 28th of the following month (`MONTHLY_DUE_DAY` stays).
  - **Corporate tax return (IS):** 25 March.
  - **Financial statements to the RNE:** 31 July.
  - **CNSS** (quarterly) is in the rules but only shows when `profile.hasEmployees` is true. The profile defaults to `{ eFiler: false, audited: false, hasEmployees: false }`; a later company-settings feature will let users change it.
  - Dates are not moved for weekends or holidays (open question 2). Each item shows "Vérifiez la date sur le site des impôts" in its tooltip.
- **D5. The month to declare** is the one `monthlyDeadline(today)` returns (the previous month until the 28th, then the current month). The domain function replaces `apps/web/src/lib/deadline.ts`, and the web keeps a thin re-export.
- **D6. Figures are book balances of posted entries up to today**, on the accounts mapped to system roles, each account including its sub-accounts by code prefix:
  - **Banque:** every account linked to a bank account, plus `BANK_DEFAULT`, summed in TND as booked.
  - **Caisse:** `CASH`.
  - **Clients:** `CLIENTS`, debit minus credit.
  - **Fournisseurs:** `SUPPLIERS`, credit minus debit.
  - **À payer:** `tva.due + withholding.withheldTotal + stampDuty` from the month to declare's summary (stored if locked, computed otherwise). If the VAT nets to a credit instead, show "Crédit de TVA" with `tva.newCredit`.
  - Each figure states what it is, e.g. "Solde comptable au 05/12/2026" and "écritures comptabilisées".
- **D7. Both roles see the same dashboard.** No new permission.
- **D8. No new table or migration.** Everything is read from existing tables. The counts use indexed columns (status, entry_id, tenant_id). If the endpoint goes over 150 ms on the demo company, add an index then, not before.
- **D9. Owner-friendly words with the accounting term kept.** For example, "Brouillons à comptabiliser", and "Clients : ce qu'on vous doit" with "solde du compte 411" as a hint. The voice rules in `docs/design.md` still apply.

## Risks and mitigations

- **The figures disagree with the reports.** Mitigation: the same SQL rules as the balance (posted entries only, `numeric(18,3)` → Money), plus an integration test that compares one figure with the trial balance.
- **Deadline rules are wrong or change.** Mitigation: rules are dated data with a source, unit-tested, and listed as open questions for the accountant to confirm. The UI says to check the official site.
- **Slow dashboard on large files.** Mitigation: counts only (no row lists), one transaction, and a timing check on the demo seed.
- **Noise: too many items for a new company.** Mitigation: zero-count items are hidden, and the setup checklist still leads until it is done.

## Open questions

1. **E-filers:** is the monthly deadline the 20th for companies that file online? The research suggests so, but it is not verified. Default here: the 28th for everyone. Should the 20th wait for company settings?
2. **Weekends and holidays:** does a deadline that falls on a non-working day move to the next working day? Default: not moved; the UI says to check the official date.
3. **CNSS:** is the deadline the 15th day after each quarter? Default: rule present, hidden while `hasEmployees` is false.
4. **Audited companies:** IS on 25 June instead of 25 March. Default: rule present, `audited` false.
5. **Quarterly IS instalments (acomptes provisionnels):** add them (the 28th of June, September and December)? Not in the brief; left out unless you want them.
