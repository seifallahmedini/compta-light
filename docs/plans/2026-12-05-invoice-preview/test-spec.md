# Test spec: invoice preview

## Unit tests

| ID    | Step | Behaviour                         | Input                                            | Expected                                                                                                              |
| ----- | ---- | --------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| U-101 | 1    | Whole dinars                      | `1.000`, `21.000`, `80.000`, `200.000`           | "un dinar", "vingt et un dinars", "quatre-vingts dinars", "deux cents dinars"                                         |
| U-102 | 1    | Dinars and millimes               | `1203.500`                                       | "mille deux cent trois dinars et cinq cents millimes"                                                                 |
| U-103 | 1    | Millimes only, singular           | `0.001`, `0.250`                                 | "zéro dinar et un millime", "zéro dinar et deux cent cinquante millimes"                                              |
| U-104 | 1    | Large amounts                     | `72950.000`, `1000000.000`, `2000000.000`        | "soixante-douze mille neuf cent cinquante dinars", "un million de dinars", "deux millions de dinars"                  |
| U-105 | 1    | French rules                      | `71`, `81`, `91`, `180`, `1000`, `2080`          | "soixante et onze", "quatre-vingt-un", "quatre-vingt-onze", "cent quatre-vingts", "mille", "deux mille quatre-vingts" |
| U-106 | 1    | Negative and zero                 | `-5.000`, `0.000`                                | "moins cinq dinars", "zéro dinar"                                                                                     |
| U-111 | 2    | Sale: company sells, partner buys | sale input, company, partner with MF and address | seller = company (name, MF formatted), buyer = partner (name, MF, address), title "Facture"                           |
| U-112 | 2    | Purchase: partner sells           | purchase input                                   | seller = partner, buyer = company                                                                                     |
| U-113 | 2    | Totals are the booked ones        | 2 lines at 19 % and 7 %, stamp, RS 3 %           | TVA per rate, stamp, TTC, RS and net equal `built.totals`                                                             |
| U-114 | 2    | Line labels                       | line with label / without label                  | label, or the account label passed in                                                                                 |
| U-115 | 2    | Amount in words of TTC            | TTC 1 191.000                                    | "mille cent quatre-vingt-onze dinars"                                                                                 |
| U-116 | 2    | Missing mentions                  | sale to a partner without MF; no lines           | `CLIENT_MF` listed; `LINES` listed                                                                                    |
| U-117 | 2    | Nothing missing                   | complete purchase                                | `[]`                                                                                                                  |
| U-121 | 3    | Addresses                         | v188-simple                                      | supplier and buyer addresses read                                                                                     |
| U-122 | 3    | Quantity and unit price           | v188-simple                                      | line quantity "1" and unit price from I-183                                                                           |
| U-123 | 3    | CEV kept only if PNG ≤ 200 KB     | fixture CEV / non-PNG base64 / oversize          | kept / null / null                                                                                                    |
| U-124 | 3    | Optional fields absent            | v188-minimal                                     | parse succeeds, fields null                                                                                           |
| U-125 | 3    | Existing behaviour unchanged      | all fixtures                                     | existing parse and toPurchase tests pass                                                                              |
| U-131 | 4    | Supplier sells, totals printed    | v188-simple                                      | seller = supplier, TTC = printed 72 950,000                                                                           |
| U-132 | 4    | Multi-rate with FODEC             | v188-multirate                                   | TVA rows per rate, FODEC under other taxes                                                                            |
| U-133 | 4    | Title by document type            | I-11, I-12                                       | "Facture", "Avoir"                                                                                                    |
| U-134 | 4    | TTN reference, CEV, signature     | signed fixture                                   | shown fields set                                                                                                      |

## Web tests

| ID    | Step | Behaviour                 | Expected                                                                       |
| ----- | ---- | ------------------------- | ------------------------------------------------------------------------------ |
| W-141 | 5    | Renders a view            | headings for seller and buyer, lines table, totals, words                      |
| W-142 | 5    | No HTML injection         | a label `<img src=x onerror=…>` shows as text, no `img` element except the CEV |
| W-143 | 5    | Reduced view note         | `reduced` shows the explanation                                                |
| W-144 | 5    | Optional parts hidden     | no RS → no RS/net rows; no CEV → no image                                      |
| W-145 | 5    | Accessible                | a `region`/`article` named after the document, tables with headers             |
| W-151 | 6    | Switch                    | "Facture" shows the invoice, "Écriture" the entry table                        |
| W-152 | 6    | Live update               | typing an HT updates the invoice total and words                               |
| W-153 | 6    | Missing mentions          | sale to a partner without MF shows "Matricule fiscal du client"                |
| W-154 | 6    | Agrandir                  | opens the dialog with the full-size invoice                                    |
| W-161 | 7    | Voir la facture on import | dialog with supplier, lines, TTN reference                                     |
| W-162 | 7    | Print and XML             | "Imprimer" calls `window.print`; XML link points to `/api/imports/:id/file`    |
| W-191 | 10   | From a posted TEIF entry  | button loads `/entries/:id/invoice`, dialog shows it                           |
| W-192 | 10   | Reduced view              | note "reconstituée à partir de l’écriture"                                     |
| W-193 | 10   | Non-invoice entry         | no button (manual OD entry)                                                    |

## Edge and error cases

- Amount in words for 0,001 and for 999 999 999,999 (no crash, correct units).
- TEIF with an address element but empty text; quantity with comma decimals ("1,000").
- CEV not base64 or not PNG; CEV over 200 KB.
- Quick entry with no partner yet: buyer/seller block shows "Tiers non choisi".
- Draft edited in the general form after quick entry: invoice endpoint answers `reduced`.
- `GET /entries/:id/invoice` for another tenant's entry: 404; for a manual OD entry: 404.

## Integration tests

| ID    | Step | Behaviour                      | Expected                                             |
| ----- | ---- | ------------------------------ | ---------------------------------------------------- |
| I-171 | 8    | Quick entry stores its input   | `source_input` equals the validated input            |
| I-172 | 8    | TEIF draft stores its input    | `source_input` set from `teifToPurchase`             |
| I-173 | 8    | Generic draft update clears it | after PUT `/entries/:id`, `source_input` is null     |
| I-181 | 9    | TEIF entry                     | `source: 'teif'`, supplier, lines and printed totals |
| I-182 | 9    | Quick entry                    | `source: 'quick'`, totals equal the posted entry's   |
| I-183 | 9    | Old quick entry (no input)     | `source: 'reduced'`, TTC and TVA from the lines      |
| I-184 | 9    | Not an invoice                 | manual entry → 404                                   |
| I-185 | 9    | Tenant isolation               | other company's entry → 404                          |

## E2E

| ID    | Step | Behaviour                                                                                                               |
| ----- | ---- | ----------------------------------------------------------------------------------------------------------------------- |
| E-201 | 11   | Quick purchase: switch to "Facture", type, see TTC and words update; post; open "Voir la facture" from the posted entry |
| E-202 | 11   | Import the garage TEIF, open "Voir la facture" (lines, addresses, TTN ref), book it, open it again from the entry       |

## Manual QA checks

- Run `pnpm dev` with the demo company (`pnpm --filter @compta/api seed:demo`).
- Quick entry: type a sale with two rates, stamp and RS; check the invoice and the booked
  entry agree; try a client without MF and see the checklist.
- Import the garage XML: open the invoice, print it (browser print preview shows only the
  invoice), download the XML.
- Open a posted invoice entry and an older one (reduced view).
- Screenshots for the PR, light and dark: `quick-invoice-*`, `teif-invoice-*`,
  `entry-invoice-*`, `entry-invoice-reduced-*`; one mobile width (390 px) of the quick entry.
