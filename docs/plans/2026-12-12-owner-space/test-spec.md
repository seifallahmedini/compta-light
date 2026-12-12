# Test spec: owner space, first slice

Amounts in TND with 3 decimals, as `Money`. Synthetic fixtures only: no real company data, no real bank statement or IBAN in the repo.

## Unit tests

| ID    | Step | Behaviour                             | Input                                               | Expected                                                                                                                                          |
| ----- | ---- | ------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-601 | 1    | Rule lookup by date                   | `yearEndRule('IS_RATE', '2026-06-01')`              | 2000 bp, source and validFrom present                                                                                                             |
| U-602 | 1    | No rule before its start              | date before every row                               | throws a clear error                                                                                                                              |
| U-603 | 1    | Instalment deadlines                  | profile `instalmentsDue: true`, today 2026-07-01    | next IS_INSTALMENT is 2026-09-28; none when the flag is false                                                                                     |
| U-604 | 2    | IS on a profit                        | result 100 000, TTC turnover 500 000, no projection | IS 20 000, minimum tax 1 000, due = IS, `applied: 'IS'`                                                                                           |
| U-605 | 2    | Minimum tax on a loss                 | result −5 000, TTC 300 000                          | IS 0, minimum 600, due 600, `applied: 'MINIMUM'`                                                                                                  |
| U-606 | 2    | Minimum tax floor                     | result −1 000, TTC 100 000                          | minimum 500 (floor)                                                                                                                               |
| U-607 | 2    | CSS with floor                        | result 1 000                                        | CSS 400 (floor); result 100 000 → 3 000                                                                                                           |
| U-608 | 2    | Credits reduce the balance            | due 20 000, RS 6 000, instalments 9 000             | balance 5 000 + CSS                                                                                                                               |
| U-609 | 2    | Surplus                               | credits above tax due                               | negative balance, labelled surplus, `toSetAside` part = 0                                                                                         |
| U-610 | 2    | Linear projection                     | half the year elapsed, result 40 000                | projected 80 000 (± days rounding), `projected: true`                                                                                             |
| U-611 | 2    | No projection under 30 days           | 10 days elapsed, project true                       | figures as they stand, `projectionNote` set                                                                                                       |
| U-612 | 2    | Instalments and set-aside             | last IS 10 000, today 2026-10-01, 3 000 paid        | instalments 3 000 each; June paid, Sept overdue, Dec due; first year (null) → none; `toSetAside` = remaining instalments + positive balance + TVA |
| U-620 | 6    | Totals with comma decimals            | "Total TTC 1.234,500"                               | 1234.500                                                                                                                                          |
| U-621 | 6    | Other number formats                  | "1 234,500", "1234.500", "1234,5"                   | 1234.500 each                                                                                                                                     |
| U-622 | 6    | Date                                  | "Date : 05/03/2026"                                 | 2026-03-05; invalid 31/02 ignored                                                                                                                 |
| U-623 | 6    | Partner MF, not ours                  | text with the company MF and a supplier MF          | supplier MF only                                                                                                                                  |
| U-624 | 6    | HT + TVA consistency                  | HT 1 000, TVA 190, TTC 1 191                        | suggestions kept; flagged `TOTALS_WITH_STAMP` when TTC = HT + TVA + 1                                                                             |
| U-625 | 6    | Nothing found                         | empty or unrelated text                             | empty suggestions, no throw                                                                                                                       |
| U-630 | 7    | Sale from TEIF                        | company is the seller, one line 19 %                | sale quick entry, client = buyer, HT/TVA/stamp as in the file                                                                                     |
| U-631 | 7    | RS on a sale                          | TEIF with a withholding amount                      | RS_RECEIVABLE line with the right code                                                                                                            |
| U-632 | 7    | Neither party is us                   | buyer and seller MF both foreign                    | `TEIF_NOT_OURS` error                                                                                                                             |
| U-633 | 7    | Credit note still refused             | document type I-12 as seller                        | `TEIF_UNSUPPORTED_DOCUMENT`                                                                                                                       |
| U-634 | 7    | Totals mismatch                       | TTC differs beyond rounding                         | refused as for purchases                                                                                                                          |
| U-640 | 9    | Bank line justified through its entry | matched line, entry with a document                 | not listed as missing                                                                                                                             |

## Integration tests (api)

| ID    | Step | Behaviour                             | Expected                                                                                                    |
| ----- | ---- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| I-601 | 3    | Migration maps IS_INSTALMENTS         | every company has the role on 4342; existing 4342 reused                                                    |
| I-602 | 3    | Set last year's IS                    | 200, value stored in millimes, audit event written                                                          |
| I-603 | 3    | Validation                            | negative or malformed amount → 400; other tenant's year → 404                                               |
| I-604 | 4    | Forecast from the ledger              | seeded sales, purchases, RS and an instalment → figures match a hand calculation                            |
| I-605 | 4    | No open year                          | 409 NO_FISCAL_YEAR                                                                                          |
| I-606 | 4    | Signed out / firm-only session        | 401 / 409 NO_COMPANY                                                                                        |
| I-610 | 5    | Upload a PDF                          | 201, status inbox, kind receipt, size and hash stored, audit                                                |
| I-611 | 5    | Upload a phone photo (JPEG)           | 201, no suggestions                                                                                         |
| I-612 | 5    | Wrong type                            | `.exe` renamed `.pdf` (sniffed) → 415                                                                       |
| I-613 | 5    | Too large                             | 10 MB + 1 byte → 413                                                                                        |
| I-614 | 5    | Duplicate                             | same bytes twice → 409 DOCUMENT_DUPLICATE with the first id                                                 |
| I-615 | 5    | Tenant isolation                      | tenant B cannot list, read or download tenant A's document (404)                                            |
| I-616 | 5    | Download                              | returns the bytes with the stored mime and a safe filename                                                  |
| I-617 | 5    | Discard                               | status discarded, hidden from inbox, audit; discarding a linked document → 409                              |
| I-618 | 6    | PDF suggestions stored                | synthetic PDF with text → suggestions in the list response                                                  |
| I-620 | 7    | Sales TEIF via Documents              | kind teif_sale, preview is a sale, import row linked                                                        |
| I-621 | 7    | Same sales TEIF twice                 | 409 duplicate                                                                                               |
| I-622 | 8    | Confirm a receipt as a purchase       | posted entry in AC, document linked, audit                                                                  |
| I-623 | 8    | Confirm as draft                      | draft entry, document linked                                                                                |
| I-624 | 8    | Confirm a TEIF document               | same result as `/imports/teif` confirm                                                                      |
| I-625 | 8    | Link to an entry in a locked month    | allowed, entry unchanged                                                                                    |
| I-626 | 8    | Create an entry in a locked month     | refused as today                                                                                            |
| I-627 | 8    | Link to both an entry and a bank line | 400                                                                                                         |
| I-628 | 9    | Missing list                          | purchase entry without document and unmatched bank debit listed; reversed entry and credit lines not listed |
| I-629 | 9    | Dashboard to-do                       | owner sees MISSING_DOCUMENTS with the count; accountant does not                                            |
| I-630 | 13   | Pack contents                         | zip has each document with the naming rule, 3 CSVs and `lisez-moi.txt` listing missing documents            |
| I-631 | 13   | Pack year filter                      | documents of other years excluded                                                                           |
| I-632 | 13   | Pack too large                        | above the cap → 413 PACK_TOO_LARGE                                                                          |
| I-633 | 13   | Pack audit and access                 | audit `pack.downloaded`; other tenant 404                                                                   |

## Web tests

| ID    | Step | Behaviour                    | Expected                                                                             |
| ----- | ---- | ---------------------------- | ------------------------------------------------------------------------------------ |
| W-601 | 10   | Owner gets the owner nav     | Accueil, Documents, Impôts, Mon comptable                                            |
| W-602 | 10   | Accountant gets the full nav | unchanged sections                                                                   |
| W-603 | 10   | Switch view                  | "Vue comptable" shows the full nav and is remembered after reload                    |
| W-604 | 10   | Palette                      | owner pages reachable from Ctrl K                                                    |
| W-610 | 11   | Upload by drop and by button | file sent, row appears in the inbox                                                  |
| W-611 | 11   | Upload errors                | duplicate, too large and wrong type show plain messages                              |
| W-612 | 11   | Confirm from suggestions     | fields pre-filled; edit; "Enregistrer la dépense" posts and the row leaves the inbox |
| W-613 | 11   | Confirm a TEIF               | invoice preview shown, review notes listed                                           |
| W-614 | 11   | Link to an existing entry    | search and pick, row becomes linked                                                  |
| W-615 | 11   | Discard with undo            | toast with "Annuler" restores the row                                                |
| W-616 | 11   | Missing tab                  | lists items; "Ajouter le justificatif" opens upload targeted at that item            |
| W-617 | 11   | Empty states                 | empty inbox and nothing missing have their own text                                  |
| W-620 | 12   | Headline and parts           | "À mettre de côté" equals the sum of its listed parts                                |
| W-621 | 12   | Minimum tax case             | says which tax applies and why                                                       |
| W-622 | 12   | Projection switch            | toggling refetches and the label changes                                             |
| W-623 | 12   | First year                   | no instalments; prompt to enter last year's IS saves and refreshes                   |
| W-624 | 12   | Rule table                   | rates with sources and dates; estimate note present                                  |
| W-625 | 12   | No open year                 | explains and links to opening a fiscal year                                          |
| W-630 | 13   | Accountant present           | shows name or firm, pack button                                                      |
| W-631 | 13   | No accountant                | shows the invite form (existing flow)                                                |
| W-632 | 13   | Pack download                | triggers the download; error toast on 413                                            |

## Edge and error cases

- Files with no extension or a misleading one: type by content.
- HEIC photos: refused with a message suggesting JPEG (most phones send JPEG through the browser).
- A PDF without text layer (scanned): no suggestions, no error.
- TEIF where the company MF is missing at sign-up: same `COMPANY_MF_UNCHECKED` note as purchases.
- Fiscal year not the calendar year: projection and instalment dates follow the fiscal year end.
- Year with no revenue: minimum tax floor and CSS floor still shown.
- Document linked, then its draft entry deleted: document returns to the inbox.
- Owner with the accountant view on: owner pages still reachable by URL.

## End-to-end

| ID    | Behaviour                                                                                            |
| ----- | ---------------------------------------------------------------------------------------------------- |
| E-601 | Owner drops a PDF receipt, confirms it, sees it leave the inbox and the purchase appear in Écritures |
| E-602 | Owner opens Impôts, enters last year's IS, sees instalments and "À mettre de côté"                   |
| E-603 | Owner downloads the year pack from Mon comptable; the file is a zip with the expected names          |

## Manual QA checks

Run locally (`npm run dev`, demo account), then capture for the PR in light, dark and mobile:

1. Owner home with the owner navigation, and the switch to the accountant view.
2. Documents: drop zone, inbox with a PDF, a photo and a TEIF; confirm sheet pre-filled; missing tab.
3. Phone: "Ajouter" opens the camera; a photo uploads and can be confirmed.
4. Impôts: profit case and minimum-tax case; first-year prompt; projection switch.
5. Mon comptable: with an accountant, without one; open the downloaded zip and check names and CSVs.
6. Accountant signs in: sees the documents attached to entries and the audit events in Historique.
