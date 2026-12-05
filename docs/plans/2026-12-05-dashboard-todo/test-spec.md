# Test spec: dashboard "À traiter", figures and deadlines

## Unit tests

| ID    | Step | Behaviour                              | Input                                       | Expected                                                                                         |
| ----- | ---- | -------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| U-301 | 1    | Monthly deadline before the 28th       | today 2026-12-05                            | due 2026-12-28, declares 2026-11, 23 days                                                        |
| U-302 | 1    | Monthly deadline on and after the 28th | 2026-12-28; 2026-12-29                      | 0 days for 2026-11; then 2027-01-28 for 2026-12                                                  |
| U-303 | 1    | Year boundary                          | 2026-12-30                                  | due 2027-01-28, declares 2026-12                                                                 |
| U-304 | 1    | Upcoming list, default profile         | today 2027-03-01, count 5                   | 28/03 (février), 25/03 IS 2026, 28/04, 28/05, 28/06; no CNSS; sorted by date                     |
| U-305 | 1    | RNE in summer                          | today 2027-07-01                            | 31/07 financial statements 2026 listed with the 28/07 return                                     |
| U-306 | 1    | Profile flags                          | `hasEmployees: true`; `audited: true`       | CNSS quarterly items appear; IS on 25/06 instead of 25/03                                        |
| U-307 | 1    | Every rule has a source and label      | `DEADLINE_RULES`                            | non-empty `source` URL and French label                                                          |
| U-311 | 2    | Empty company                          | all counts 0, year open                     | `[]`                                                                                             |
| U-312 | 2    | Order                                  | every count > 0                             | NO_FISCAL_YEAR, DECLARATION_BLOCKED, DECLARATION_WARNINGS, TEIF_PENDING, BANK_UNMATCHED…, DRAFTS |
| U-313 | 2    | Bank per account                       | 2 accounts, 3 and 0 unmatched               | one BANK_UNMATCHED item (3) with its account id                                                  |
| U-314 | 2    | Ready to declare                       | month open, no blockers, deadline in 8 days | DECLARATION_READY tone `ready`                                                                   |
| U-315 | 2    | Not ready when blocked                 | drafts in month                             | DECLARATION_BLOCKED, no DECLARATION_READY                                                        |
| U-316 | 2    | Locked month                           | month status locked                         | no declaration items                                                                             |

## Integration tests

| ID    | Step | Behaviour                       | Expected                                                                                                                                    |
| ----- | ---- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| I-321 | 3    | Fresh company with 2027 open    | `todo` counts all 0, `declaration.month` = month to declare                                                                                 |
| I-322 | 3    | Drafts                          | 2 drafts (one in the declared month) → drafts 2, declaration.draftCount 1                                                                   |
| I-323 | 3    | Pending TEIF                    | upload without confirm → teifPending 1; after confirm → 0                                                                                   |
| I-324 | 3    | Bank lines                      | imported statement with 3 lines, one matched → unmatched 2 for that account                                                                 |
| I-325 | 3    | Earlier open months             | posted entries in Oct and Nov, Nov declared month, Oct open → earlierOpenMonths ["2026-10"]                                                 |
| I-326 | 3    | Tenant isolation                | another company's drafts and bank lines are not counted                                                                                     |
| I-331 | 4    | Receivables                     | posted sale 1 191 TTC → clients 1191.000; matches the trial balance for 4111                                                                |
| I-332 | 4    | Payables                        | posted purchase 595 → suppliers 595.000                                                                                                     |
| I-333 | 4    | Bank                            | opening OD 10 000 on the bank account → bank 10000.000, no double count with BANK_DEFAULT                                                   |
| I-334 | 4    | Drafts and future dates ignored | draft sale, sale dated after today → not in figures                                                                                         |
| I-335 | 4    | Taxes to pay                    | month with collected 380, deductible 190, RS withheld 35.700, stamp 1 → toPay 226.700; a credit month → credit shown, toPay RS + stamp only |

## Web tests

| ID    | Step | Behaviour               | Expected                                                                                                         |
| ----- | ---- | ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| W-341 | 5    | Items render with links | each item's link points to its screen (`/ecritures?statut=brouillon`, `/banque?compte=…`, `/declaration?mois=…`) |
| W-342 | 5    | Count wording           | 1 → singular, 3 → plural ("3 brouillons à comptabiliser")                                                        |
| W-343 | 5    | All done                | empty list → "Rien à traiter" with the next deadline                                                             |
| W-344 | 5    | Error                   | `/dashboard` 500 → banner with "Réessayer", rest of the page usable                                              |
| W-345 | 5    | Accessible              | a list named "À traiter", links named by their sentence                                                          |
| W-351 | 6    | Figures shown           | five figures formatted "1 191,000", hint with the date                                                           |
| W-352 | 6    | VAT credit              | `tva.newCredit` > 0 → "Crédit de TVA" instead of "À payer"                                                       |
| W-353 | 6    | Negative balance        | bank -250 → "− 250,000" with the "à découvert" hint                                                              |
| W-354 | 6    | Links                   | Clients links to the grand livre on 411; À payer to the declaration                                              |
| W-361 | 7    | Nearest deadline        | countdown and month track for the first deadline                                                                 |
| W-362 | 7    | Next deadlines          | four more with date and period                                                                                   |
| W-363 | 7    | Urgent                  | ≤ 5 days → `data-urgent`                                                                                         |
| W-371 | 8    | Checklist folds         | all done → "Mise en place terminée", "Revoir" expands it                                                         |
| W-372 | 8    | Checklist stays         | step left → full checklist first                                                                                 |

## End-to-end

| ID    | Step | Scenario                                                                                                                                                      |
| ----- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E-381 | 9    | Busy company: a draft, a pending TEIF and unmatched bank lines show as three items; each link opens the right screen; after posting the draft the count drops |
| E-382 | 9    | Figures agree with the balance page for 411 and the bank account                                                                                              |

## Edge and error cases

- No fiscal year at all: only `NO_FISCAL_YEAR` plus setup; figures show 0,000 with "Ouvrez un exercice".
- Month to declare outside any fiscal year (e.g. company created in December, declaring November): no declaration items.
- Bank account in USD: its book balance in TND is summed; the hint says "en dinars, au cours comptabilisé".
- Accounts whose system role is unmapped: that figure is hidden, not 0.
- Today on the 28th: deadline today (0 days, urgent), the month to declare is still the previous one.
- Very large counts (1 000+): shown as numbers, the list stays one line per item.

## Manual QA checks

- `pnpm dev` with the demo company (`pnpm --filter @compta/api seed:demo`): check that each item opens the right screen and the figures match the balance.
- Clear every item (post drafts, book the TEIF, match lines) and see "Rien à traiter".
- Check the 28th rollover by running the API tests with `?today=` (test-only).
- Screenshots for the PR, light and dark: `dashboard-busy-*`, `dashboard-done-*`, `dashboard-mobile`.
