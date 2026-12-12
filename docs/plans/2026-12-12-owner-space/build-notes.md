# Build notes: owner space, first slice

## Branch

`feature/owner-space`, stacked on `feature/unslop-ui` (itself on `feature/accountant-platform`).

## Steps completed

| Step                                          | Commit        | Tests                       |
| --------------------------------------------- | ------------- | --------------------------- |
| 1 Year-end tax rules and instalment deadlines | 0fac0c4       | U-601–U-603                 |
| 2 Year-end forecast calculation               | 1957409       | U-604–U-612                 |
| 3 IS instalments account and last year's IS   | 7076fb1       | I-601–I-603                 |
| — Keep vendored skills out of lint            | f5fccf6       | lint                        |
| 4 Forecast endpoint                           | 4ba0412       | I-604, I-604b, I-605, I-606 |
| 5 Documents table and upload                  | 913beaf       | I-610–I-617                 |
| 6 Suggestions from PDF text                   | d1bc469       | U-620–U-625, I-618          |
| 7 Sales El Fatoora import                     | 5944a0f       | U-630–U-634, I-620, I-621   |
| 8 Confirm or link a document                  | 9a6917d       | I-622–I-627                 |
| 9 Missing documents                           | 9436714       | I-628, I-629, U-640         |
| 10 Owner navigation                           | a45b5b2       | W-601–W-604                 |
| 11 Documents page                             | bd7ae60       | W-610–W-617                 |
| 12 Impôts page                                | 9eaa97e       | W-620–W-625                 |
| 13 Accountant page and year pack              | 89b958a       | I-630–I-633, W-630–W-632    |
| 14 End-to-end, screenshots and docs           | (this commit) | E-601–E-603                 |

## Deviations from the plan

- **Money columns.** `fiscal_years.previous_is` is `numeric(18,3)` like every other money column, not bigint millimes as the plan said.
- **Account 4342.** It already existed in the chart; the migration only maps the new `IS_INSTALMENTS` role to it (and the chart CSV now carries the role).
- **Document status is derived, not stored**: discarded if `discarded_at` is set, linked if it justifies an entry or a bank line, else inbox. Deleting the draft a document justified therefore sends it back to the inbox by itself (tested).
- **Extra endpoints**: `POST /documents/:id/restore` (for the undo toast, W-615) and `POST /documents/:id/unlink` (detach before discarding). Both small and audited through the existing actions.
- **U-631** (RS on a sale): TEIF files carry no withholding amount, so the withholding comes from the client's usual RS code, as for purchases. Same result: an RS receivable line and a review note.
- **Sales TEIF with taxes other than TVA** (FODEC…) are refused with a message to enter them by hand: those taxes are collected for the State, not revenue.
- **U-640** is an API test: the "justified through the invoice it paid" rule lives in the SQL of the missing list.
- **"À mettre de côté"** includes the whole monthly return of the month being declared (TVA, RS withheld, stamp duty), the amount the dashboard already shows as to pay; it is labelled "Déclaration mensuelle en cours".
- **Instalments in the balance.** The balance for 25 March credits all of the year's scheduled instalments (or more if more was paid); the instalments still to pay are a separate part of the amount to set aside. The tax line says "payés ou à payer".
- **Accountant name.** "Mon comptable" lists members with the accountant role (firm staff included) but not the firm's name: no endpoint gives a company its firm yet.
- **Test corrections in my own new tests** (not in existing ones): the RS base excludes stamp duty (357.000, not 357.030); an entry's journal is `journal.code`; the pack test dates its inbox document inside the year it packs.
- **Copy changes in older screens**: one new to-do item (`MISSING_DOCUMENTS`, owners only) and a label for the instalment deadline.

## Design decisions

`docs/design.md`, new section "Owner space": role-based navigation, plain vocabulary, the two-pane Documents layout, the "À mettre de côté" headline with its strip of parts (the one bold element), undo toasts. Fixes made after reviewing the screenshots: visible "Classée en" label, aligned TVA select, tidied PDF text in hints, no empty PDF frame on phones, the projection switch on one line.

## Known issues or follow-ups

- **PDF preview** uses the browser's viewer in a frame: it shows in desktop browsers, not in headless Chromium (screenshots show a blank frame) nor on most phones (a link is shown there instead). A rendered first page would be better.
- **Tax rules to confirm** with the accountant before showing this to anyone else (plan open question 6): IS 20 %, minimum tax 0.2 % of TTC turnover with a 500 TND floor, CSS 3 % with a 400 TND floor, instalments 30 % on 28 June, September and December.
- **The supplier name** is not read from the PDF (only MF, date and totals); the owner types it.
- **Owner on the old import screen**: `/ecritures/import` now accepts sales TEIF too, but its labels still say "Fournisseur".
- **Files in Postgres** (10 MB each, pack capped at 200 MB): move to object storage before many companies use it.
- **TEJ certificates, salary vs dividend, TTN issuing, accountant requests**: next slices, as planned.
- The date input shows the browser's own format (US format in the headless screenshots).

## Test results

- Vitest: 91 files, 557 tests passed (domain, API, web).
- Playwright: 20 passed, 33 skipped (screenshot tests run on demand); the owner screenshots ran separately and passed.
- Lint, typecheck and Prettier clean.
