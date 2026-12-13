# Test spec: an easier owner flow, with AI reading of receipts

Synthetic data only. No test calls a real AI service: the API uses a fake `ReceiptReader`; the Anthropic client is tested by intercepting its HTTP request.

## Unit tests (domain and web pure functions)

| ID    | Step | Behaviour                               | Input                                                     | Expected                                                                         |
| ----- | ---- | --------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------- |
| U-701 | 1    | Category resolves to the chart account  | `FOURNITURES` with 606 in the chart                       | 606's id                                                                         |
| U-702 | 1    | Missing or archived account falls back  | 6278 absent                                               | DEFAULT_EXPENSE id, `fallback: true`                                             |
| U-703 | 1    | Account back to category                | 626's id                                                  | `TELECOM`; unknown account → null (shown as "Autre compte")                      |
| U-704 | 1    | Proposal from text suggestions only     | date, TTC, MF high                                        | those fields high, partner name missing → `missing: ['partnerName','reference']` |
| U-705 | 1    | Known supplier fills category, rate, RS | partner with 626 and TVA19                                | `categoryCode: 'TELECOM'`, `taxCode: 'TVA19'` medium, `partnerId` set            |
| U-706 | 1    | Memory never overrides totals or dates  | partner memory + read TTC                                 | TTC and date from the reading                                                    |
| U-707 | 1    | AI values carry their confidence        | AI medium date, low TTC                                   | date medium, TTC low, TTC in `unsure`                                            |
| U-708 | 1    | Text-layer exact value wins over AI     | text MF high, AI MF different                             | text MF kept                                                                     |
| U-709 | 1    | Defaults                                | nothing known                                             | kind purchase, TVA19, category AUTRES, stamp false                               |
| U-710 | 1    | Ready for one-tap                       | all required present and none low                         | `ready: true`; any low → false                                                   |
| U-711 | 2    | Supplier name read                      | "PAPETERIE DU LAC\nRue…\nMF : 7654321C/A/M/000"           | `Papeterie du Lac` (as printed, trimmed)                                         |
| U-712 | 2    | Labels are not names                    | first line "FACTURE"                                      | next meaningful line                                                             |
| U-713 | 2    | Invoice number                          | "FACTURE N° PL-2026-0412", "Réf : 88120", "Ticket 004512" | each number                                                                      |
| U-714 | 2    | Rate from HT and TVA                    | 100 / 19, 100 / 13, 100 / 7                               | TVA19, TVA13, TVA7; 100 / 15 → none                                              |
| U-715 | 2    | Text values are high and tagged         | any                                                       | `confidence: 'high'`, `source: 'text'`                                           |
| U-720 | 5    | Amounts parsed to millimes              | "12,500", "1.234,500", "12.5"                             | 12.500, 1234.500, 12.500                                                         |
| U-721 | 5    | Totals check with stamp                 | HT 100, TVA 19, stamp 1, TTC 120                          | passes; TTC 121 → `TOTALS_MISMATCH`, TTC low                                     |
| U-722 | 5    | Unknown rate                            | 15 %                                                      | `UNKNOWN_RATE`, rate low                                                         |
| U-723 | 5    | Future or implausible date              | tomorrow; 1990                                            | `DATE_FUTURE`; `DATE_IMPLAUSIBLE`                                                |
| U-724 | 5    | MF format                               | valid; "1234567I/A/M/000"                                 | kept; invalid dropped with `MF_INVALID`                                          |
| U-725 | 5    | Several rates                           | lines 19 % and 7 %                                        | `mixedRates: true`, taxCode not proposed                                         |
| U-726 | 5    | Arabic name                             | name as printed in Arabic + Latin version                 | Latin used as partner name, printed kept as source                               |
| U-727 | 5    | Schema rejects extra fields             | unknown key                                               | parse fails                                                                      |
| U-728 | 13   | Evaluation scoring                      | 3 expected rows, fake readings                            | per-field accuracy and mismatch list                                             |
| U-729 | 13   | Script refuses a folder inside the repo | path under the repo                                       | error                                                                            |

## Integration tests (api)

| ID    | Step | Behaviour                                   | Expected                                                                                              |
| ----- | ---- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| I-701 | 3    | Partner default rate                        | stored, returned, invalid code → 400                                                                  |
| I-702 | 3    | AI columns default off                      | new company: enabledAt null                                                                           |
| I-703 | 4    | Proposal on the inbox                       | PDF with a known supplier's MF → proposal with partnerId, category, rate                              |
| I-704 | 4    | Name match                                  | "papeterie du lac" vs "Papeterie du Lac" → same partner                                               |
| I-705 | 4    | Confirm creates the partner                 | new name + valid MF → partner created, entry linked to it                                             |
| I-706 | 4    | Remember                                    | `remember: true` → partner account and rate saved; false → unchanged                                  |
| I-707 | 4    | Duplicate check now runs                    | second document, same supplier and number → 409 DUPLICATE_INVOICE                                     |
| I-708 | 4    | Partner of another company never matched    | same MF in tenant B → not used                                                                        |
| I-709 | 4    | Invalid MF not stored                       | "ABC" → partner created without MF                                                                    |
| I-710 | 5    | Claude request shape                        | image → image block base64, PDF → document block, model and output format set, no tools               |
| I-711 | 5    | No key                                      | `app.ai` null, nothing called                                                                         |
| I-712 | 6    | Settings read                               | available false without key; true with fake                                                           |
| I-713 | 6    | Owner turns it on and off                   | timestamps, audit events                                                                              |
| I-714 | 6    | Accountant cannot change it                 | 403                                                                                                   |
| I-715 | 6    | Without a key                               | PUT → 409 AI_UNAVAILABLE                                                                              |
| I-716 | 7    | Read merges into suggestions                | fake reading → suggestions with source ai and confidences; audit ok                                   |
| I-717 | 7    | Setting off                                 | 409 AI_DISABLED, reader not called                                                                    |
| I-718 | 7    | Not a receipt / linked / other company      | 409 / 409 / 404                                                                                       |
| I-719 | 7    | Failed checks retry with the fallback model | first reading inconsistent, second fine → fallback used, `retried: true`                              |
| I-720 | 7    | Still failing                               | fields flagged low, outcome checks_failed                                                             |
| I-721 | 7    | Reader error or timeout                     | 200, document unchanged, outcome error/timeout, audit                                                 |
| I-722 | 7    | Text-layer MF kept                          | text MF and AI MF differ → text kept                                                                  |
| I-723 | 7    | No transaction held during the call         | the fake reader runs a query on another connection while waiting; upload of another document succeeds |
| I-724 | 7    | Rate limit                                  | 61st read in the window → 429                                                                         |

## Web tests

| ID    | Step | Behaviour                                 | Expected                                                           |
| ----- | ---- | ----------------------------------------- | ------------------------------------------------------------------ |
| W-701 | 8    | Ready proposal shows the card             | supplier, amount, date, category; Valider posts with partnerId     |
| W-702 | 8    | Medium fields are marked                  | mark and "à vérifier" text on that field                           |
| W-703 | 8    | Missing or low opens the form             | form shown, missing field marked                                   |
| W-704 | 8    | Modifier opens the form with the proposal | values pre-filled                                                  |
| W-705 | 8    | Category picker                           | plain labels; "Autre compte…" shows the account picker             |
| W-706 | 8    | Remember                                  | ticked for a new supplier, sent as `remember: true`                |
| W-707 | 8    | Ticket without number                     | reference "Ticket du 4 décembre 2026 (xxxx)" sent                  |
| W-708 | 8    | Draft                                     | "Garder en brouillon" sends post false                             |
| W-709 | 9    | Inbox row shows supplier and amount       | from the proposal; file name secondary                             |
| W-710 | 9    | Auto-read after upload when on            | read called, "Lecture…" then the card                              |
| W-711 | 9    | Read failure                              | "Lecture impossible, complétez à la main", form available          |
| W-712 | 9    | Not read when off                         | no read call                                                       |
| W-713 | 9    | Attach search                             | typing filters by supplier and amount; choose and Joindre          |
| W-714 | 10   | Consent dialog content                    | what, to whom, retention, how to turn off                          |
| W-715 | 10   | Enable                                    | PUT enabled true, line now says "activée"                          |
| W-716 | 10   | Accountant sees the state only            | no button                                                          |
| W-717 | 10   | Not available                             | no line at all                                                     |
| W-718 | 11   | Profit case sentences                     | profit, IS applies, balance date                                   |
| W-719 | 11   | Loss case                                 | minimum tax sentence                                               |
| W-720 | 11   | Surplus                                   | surplus sentence, no balance to set aside                          |
| W-721 | 11   | Next actions                              | overdue instalment first, missing documents, last year's tax       |
| W-722 | 11   | Too early                                 | sentence says no projection                                        |
| W-723 | 11   | Rendered on Impôts                        | "En clair" and "Que faire maintenant"                              |
| W-724 | 12   | Owner view index is the owner home        | owner sees "Mon espace", accountant view sees the dashboard        |
| W-725 | 12   | Figures and links                         | set-aside total, waiting and missing counts link to the right tabs |
| W-726 | 12   | Next dates                                | two dates in coral order                                           |
| W-727 | 12   | Drop on home                              | file uploaded, link to Documents                                   |
| W-728 | 12   | No fiscal year                            | plain message, no broken figure                                    |

## Edge and error cases

- A known supplier whose account was archived: category falls back, marked medium.
- Partner name match with accents and case ("Société" vs "SOCIETE").
- AI returns an empty reading (blank photo): nothing merged, outcome checks_failed, the form opens.
- Document deleted or discarded during the reading: the save step finds it no longer in the inbox and does not write.
- The setting turned off while a reading is running: the result is still saved (consent was given when it started) and audited.
- Two uploads of the same supplier and number: the second confirm is refused by the duplicate check with the existing message.

## End-to-end

| ID    | Behaviour                                                                                |
| ----- | ---------------------------------------------------------------------------------------- |
| E-701 | Owner home: figures and links, then Documents                                            |
| E-702 | A PDF from a supplier seen before is confirmed with one click (Valider)                  |
| E-703 | Owner turns on automatic reading, drops a photo, the fake reader fills the card, Valider |
| E-704 | Impôts shows the plain-language explanation and next actions                             |

## Manual QA checks

Run locally with a real `ANTHROPIC_API_KEY` (only if you accept the data flow for your own company), then capture light, dark and mobile:

1. Owner home, accountant view switch.
2. Documents: a PDF from a known supplier (one click), a new supplier (Retenir), a phone photo with reading on, a failed reading.
3. Consent dialog; turning it off again; history shows both events.
4. Impôts: profit and loss cases with the explanation.
5. Run `npm run ai:eval -w apps/api -- <folder>` on a few real receipts and keep the output out of the repo.
