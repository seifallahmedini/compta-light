# Test spec: monthly close for the owner

Synthetic data only. No test calls a real AI service (fake reader; providers tested at the HTTP boundary). No real bank statement or RS certificate is used anywhere: statements and certificates in tests are generated PDFs with invented names, matricules and amounts.

## Unit tests (domain and web pure functions)

| ID    | Step | Behaviour                             | Input                                                                      | Expected                                                          |
| ----- | ---- | ------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| U-801 | 1    | Valid certificate reading accepted    | payer, MF, date, reference, base 1000.000, rate 1.5 %, amount 15.000       | parsed, every field has value, confidence, source text            |
| U-802 | 1    | Amount must equal base × rate         | base 1000.000, rate 1.5 %, amount 20.000                                   | `AMOUNT_MISMATCH`, amount and base low confidence                 |
| U-803 | 1    | Rounding tolerance of one millime     | base 333.333, rate 1.5 %, amount 5.000                                     | passes                                                            |
| U-804 | 1    | Payer MF checked                      | valid; "1234567I/A/M/000"                                                  | valid kept; invalid dropped with `MF_INVALID`                     |
| U-805 | 1    | Date plausibility                     | tomorrow; 1990                                                             | `DATE_FUTURE`; `DATE_IMPLAUSIBLE`                                 |
| U-806 | 1    | Unusual rate is flagged, not rejected | rate 4 %                                                                   | `UNUSUAL_RATE`, rate medium, value kept                           |
| U-807 | 2    | Month of a certificate or statement   | explicit `2026-11`                                                         | `2026-11`                                                         |
| U-808 | 2    | Month of a receipt                    | read date 2026-11-30, uploaded 2026-12-02                                  | `2026-11`; without a read date `2026-12`                          |
| U-809 | 2    | Checklist complete                    | purchases and sales confirmed, certificate for each RS sale, one statement | all slots ok, `ready: true`                                       |
| U-810 | 2    | Item left in the inbox blocks         | one inbox document dated in the month                                      | `ready: false`, blocker count 1                                   |
| U-811 | 2    | Missing statement blocks              | no statement                                                               | statement slot `missing`, `ready: false`                          |
| U-812 | 2    | Drafts block                          | one draft entry in the month                                               | blocker `drafts: 1`                                               |
| U-813 | 2    | Foreign-currency item counted         | inbox document with `currency: 'USD'`                                      | blocker `foreignWithoutDinar: 1`                                  |
| U-814 | 2    | Exact match is certified              | sale RS 15.000 for customer A, certificate 15.000 for A                    | `certified`                                                       |
| U-815 | 2    | RS booked without certificate         | sale RS 15.000, no certificate                                             | `missing`                                                         |
| U-816 | 2    | Different amounts                     | booked 15.000, certified 12.000                                            | `mismatch` with both amounts                                      |
| U-817 | 2    | Certificate without a sale            | certificate for customer B, no sale                                        | listed in `orphans`                                               |
| U-818 | 2    | Two equal candidates                  | two sales A, same RS amount, one certificate                               | `ambiguous`, no link chosen                                       |
| U-820 | 3    | Due day by profile                    | remote true; false                                                         | 20th; 28th                                                        |
| U-821 | 3    | Unknown profile                       | `null`                                                                     | 28th, `assumed: true`                                             |
| U-822 | 3    | Saturday carries to Monday            | 28 March 2026                                                              | 30 March 2026                                                     |
| U-823 | 3    | Sunday carries to Monday              | 20 September 2026 (remote)                                                 | 21 September 2026                                                 |
| U-824 | 3    | Month-end Saturday                    | 28 February 2026                                                           | 2 March 2026                                                      |
| U-825 | 3    | Other rules unchanged                 | IS instalments, IS return, RNE, CNSS                                       | same dates as before                                              |
| U-830 | 9    | TVA due sentence                      | due 1 250.000, November, due 28 Dec                                        | "TVA à payer pour novembre : 1 250,000 DT…" with the date         |
| U-831 | 9    | TVA credit sentence                   | net −400.000                                                               | says a credit carried to next month                               |
| U-832 | 9    | Provisional notice                    | 2 items to process                                                         | "chiffres provisoires, 2 documents à traiter"                     |
| U-833 | 9    | RS suffered line                      | 1 certified, 1 missing                                                     | credited amount and the missing certificate named by customer     |
| U-834 | 9    | Acompte and IS lines                  | forecast with instalment due                                               | next instalment and its date                                      |
| U-835 | 9    | Assumed due date                      | `assumed: true`                                                            | adds that the 28th is assumed and asks to confirm télédéclaration |
| U-836 | 9    | No accounting codes in copy           | all month strings                                                          | no account number, no "OD", no "TVA_COLLECTED"                    |
| U-826 | 6    | Certificate prompt wording            | provider request                                                           | document text marked as data, amounts requested as printed        |

## Integration tests (API, real Postgres, fake reader)

| ID    | Step | Behaviour                               | Input                                                              | Expected                                                                                                          |
| ----- | ---- | --------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| I-801 | 4    | Migration and isolation                 | two companies                                                      | `rs_certificates` and month documents invisible across tenants; kind check requires `month` for the two new kinds |
| I-802 | 5    | Statement upload                        | PDF with `kind=bank_statement&month=2026-11`, AI consent on        | 201, month stored, suggestions empty, **fake reader called 0 times**                                              |
| I-803 | 6    | Certificate read only with consent      | consent off; consent on                                            | off: no reading, manual; on: reading and checks stored, outcome stamped                                           |
| I-804 | 5    | Duplicate file                          | same bytes twice                                                   | second refused as for receipts                                                                                    |
| I-805 | 5    | Lists separate                          | upload receipt, certificate, statement                             | `/documents` returns the receipt only; month detail returns all three in their slots                              |
| I-806 | 7    | Confirm certificate                     | valid body                                                         | row created, audit written, **no journal entry created**                                                          |
| I-807 | 7    | Link to a sale                          | entryId of a posted sale with RS; of a purchase; of another tenant | first accepted; others 409/404                                                                                    |
| I-808 | 8    | Month figures equal the tax summary     | posted sale and purchase                                           | TVA, RS, stamp equal `monthTaxSummary`                                                                            |
| I-809 | 8    | Missing document listed                 | posted purchase without document                                   | in month blockers/gaps                                                                                            |
| I-810 | 8    | Close refused with drafts               | one draft                                                          | 409 with the drafts listed (existing rule)                                                                        |
| I-811 | 8    | Close with gaps                         | statement missing                                                  | 409 with gap list; with `acceptGaps` 200, gaps in the audit event                                                 |
| I-812 | 8    | Close order                             | later month locked                                                 | 409 `LATER_PERIOD_LOCKED` (existing)                                                                              |
| I-813 | 8    | Remote-declaration setting              | owner; accountant                                                  | owner 200 and audited; accountant 403; deadline changes to the 20th                                               |
| I-814 | 8    | Foreign invoice in the month            | inbox document with `currency`                                     | listed as "montant en dinars manquant", close blocked                                                             |
| I-815 | 8    | Accountant can read a month             | accountant of the firm                                             | 200 on list and detail                                                                                            |
| I-816 | 6    | Providers build the certificate request | Anthropic and Azure                                                | request carries the certificate schema; response parsed by `RsCertificateReadingSchema`                           |
| I-817 | 12   | Pack includes month proofs              | month with certificate and statement                               | `justificatifs/2026-11/` contains both files; size cap still enforced                                             |

## Web tests

| ID    | Step | Behaviour                   | Expected                                                                         |
| ----- | ---- | --------------------------- | -------------------------------------------------------------------------------- |
| W-801 | 10   | Months list                 | one row per month with state and due date, current month first                   |
| W-802 | 10   | Month page slots            | four slots show counts and what is missing                                       |
| W-803 | 10   | Upload a statement          | file picker and drop send the right query; the slot updates; no reading message  |
| W-804 | 10   | Provisional notice          | figures labelled provisional while blockers exist                                |
| W-805 | 10   | Remote-declaration question | shown once when unknown; answering hides it and updates the date                 |
| W-806 | 10   | Keyboard use                | every slot action reachable and operable by keyboard                             |
| W-807 | 11   | Certificate one-tap card    | ready reading shows payer, amounts and the proposed sale; "Enregistrer" confirms |
| W-808 | 11   | Manual form when not ready  | low confidence or no consent opens the form                                      |
| W-809 | 11   | Mismatch display            | both amounts shown, no auto-correction                                           |
| W-810 | 11   | Ambiguous candidates        | list of sales to pick from, none preselected                                     |
| W-811 | 11   | Close dialog                | states the effect, lists gaps, "Clôturer malgré tout" only with gaps             |
| W-812 | 11   | Consent copy                | names certificates; says bank statements are never read                          |
| W-813 | 12   | Mon espace next action      | one action line for the month being declared, linking to the month               |
| W-814 | 12   | Nav and palette             | "Mois" entry and command present for owners only                                 |

## Edge and error cases

- Statement or certificate over 10 MB or of an unsupported type: refused with the receipt wording.
- Month outside any open fiscal year: upload refused with a clear message.
- Certificate in a foreign currency: stored, amounts kept as printed, flagged "montant en dinars manquant" (no conversion).
- A month with no activity at all: checklist shows "rien à déclarer ce mois" only after the owner confirms it; statement still expected.
- Reversal of a sale after its certificate was confirmed: the comparison shows the certificate as orphan.
- Re-reading a certificate already confirmed: refused (409), as for receipts.

## End-to-end tests (Playwright, fake reader, ports 3100/5174)

| ID    | Behaviour                                                                                                                                                                                                                |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| E-801 | Full month: upload and confirm a sale and a purchase, upload a certificate (read, one tap, linked to the sale), upload a statement, month turns ready, figures and due date shown, close the month, the period is locked |
| E-802 | Mismatch: certificate amount differs from the booked RS; flagged; owner closes with the gap accepted; audit shows it                                                                                                     |
| E-803 | Deadline: unknown profile shows the question and the 28th; answering yes shows the 20th (or the next Monday)                                                                                                             |
| E-804 | Foreign-currency sale stays in the inbox, blocks the month, and is listed with its currency                                                                                                                              |

## Manual QA checks

- Run locally with the demo company; open `/gerant/mois` and a month page at desktop and phone width.
- Screenshots for the PR: months list; month page empty; in progress with a blocker; certificate one-tap card; mismatch; ready; close dialog with gaps; closed month.
- With the Azure provider and a synthetic certificate PDF, check the reading outcome and timing. Do not use a real certificate in the repo or in screenshots.
- Check the consent dialog text and the settings line mention certificates and exclude statements.
