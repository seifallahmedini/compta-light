# Build notes: invoice preview

## Branch

`feature/invoice-preview`, from `feature/accounting-mvp` (not merged yet).

## Steps completed

| Step | Title                                                               | Commit  | Tests                             |
| ---- | ------------------------------------------------------------------- | ------- | --------------------------------- |
| 1    | Amount in words (French, dinars and millimes)                       | 1af3b7b | U-101 … U-106                     |
| 2    | Invoice view-model from quick entry                                 | afa8a41 | U-111 … U-117                     |
| 3    | TEIF parser reads addresses, quantities, unit prices, CEV and dates | 0a36751 | U-121 … U-125, XAdES signing time |
| 4    | Invoice view-model from TEIF                                        | f3673f3 | U-131 … U-134                     |
| 5    | `<InvoiceDocument>` component                                       | b569617 | W-141 … W-145                     |
| 6    | Quick entry shows the invoice while typing                          | 284c124 | W-151 … W-154                     |
| 7    | TEIF import card "Voir la facture"                                  | 161205a | W-161 … W-162                     |
| 8    | Store the quick-entry input on the entry (migration 0027)           | e7dc218 | I-171 … I-173                     |
| 9    | `GET /entries/:id/invoice`                                          | 47ee136 | I-181 … I-185                     |
| 10   | "Voir la facture" from an entry                                     | c681875 | W-191 … W-193                     |
| 11   | End-to-end tests and screenshots                                    | a8a107b | E-201, E-202                      |

## Deviations from the plan

- **Shared `<InvoiceDialog>`** (step 7): the wide modal with "Imprimer" and "Télécharger le XML" is one component used by quick entry, the import card and the entry page, instead of three modals.
- **Printing** uses a class on `<html>` (`printing-invoice`) set around `window.print()`, so only the sheet prints and other pages print as before.
- **Withholding row** on the sheet reads "Retenue à la source" with the rate's label as a second line, instead of the long rate label alone.
- **Side view default** (step 6): the quick-entry side column opens on "Écriture" (the existing behaviour) and remembers the last choice per browser. The plan did not name a default.
- **`source_input` keeps the input as sent** after validation (amounts such as `"1000"` are not rewritten to `"1000.000"`); the rebuild normalises them.
- **Reversals and manual entries** return 404 from `/entries/:id/invoice` (only `quick-sale`, `quick-purchase` and `teif` sources are invoices).
- **Fallbacks:** a TEIF file that no longer parses, or a stored input that no longer builds (chart or application accounts changed), falls back to the reduced view rather than failing.
- **Test helper:** `e2e/fixtures/exemple.ts` signs up the company the TEIF fixtures are addressed to (shared by the e2e spec and the screenshots).

## Design decisions

See `docs/design.md`, section "Invoice preview": white sheet with fixed ink in both themes, title in the display face over a 2px rule, TTC and net on a double rule, the amount-in-words closing sentence, dashed "Aperçu de contrôle" tag, amber missing-mentions box (first in the compact sheet), container query for narrow sheets, print rules.

## Known issues or follow-ups

- Quantity and unit price are not typed in quick entry (D8), so typed invoices show no Qté / P.U. columns.
- The company has no address yet (D8): the seller block of sales shows name and MF only.
- The TEIF fixtures' CEV is a 1×1 placeholder PNG; check the QR rendering on a real El Fatoora file during QA.
- Credit notes (I-12) render with the title "Facture d’avoir" but import still refuses them (unchanged).
- `<Modal>` does not portal; anything that opens one must not sit inside a `<p>` (the source note became a `<div>`).

## Test results

- Unit and integration (Vitest, domain + api + web): **380 passed**.
- End-to-end (Playwright): **13 passed**, 25 skipped (screenshot-only specs).
- Lint and typecheck: clean.
