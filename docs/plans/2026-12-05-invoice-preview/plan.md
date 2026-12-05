# Plan: invoice preview

## Goal

Show the invoice **as a document** wherever an invoice is being booked or looked up, so the
owner and the accountant can check it against the paper or e-invoice without reading journal
lines:

1. in "Facture saisie", live while typing;
2. on each imported El Fatoora (TEIF) invoice, before booking it;
3. from a posted entry that came from an invoice ("Voir la facture").

It is a **control view of an invoice being booked** ("aperçu de contrôle"), not invoicing:
nothing is numbered, issued or sent.

## Chosen approach

Brainstorm Option A (`docs/brainstorm/2026-12-05-invoice-preview.md`): one shared view-model
built in `packages/domain` and one HTML/CSS `<InvoiceDocument>` React component. No new
dependency; it reuses the live computation quick entry already runs in the browser
(`buildQuickEntry`) and the TEIF parser. Chosen for best value for effort; attachments of the
real document (Option B) and a PDF export (Option C) are left for later.

## Scope

- **Domain**
  - `InvoiceView` type and builders: `invoiceViewFromQuick(input, built, parties)` and
    `invoiceViewFromTeif(invoice)`. Both give: document title (Facture / Avoir), number, date,
    seller and buyer blocks (name, MF formatted, address when known), lines (label, quantity
    and unit price when known, HT, TVA rate), TVA by rate, other taxes (FODEC), stamp, total
    TTC, withholding and net to pay, amount in words, and **missing mentions**.
  - `amountInWords(millimes)` in French for dinars and millimes ("mille deux cent trois dinars
    et cinq cents millimes").
  - `missingMentions(view)`: Code de la TVA art. 18-II items the invoice lacks (client MF on a
    sale, supplier MF on a purchase, number, date, at least one line, TVA detail).
- **TEIF parser**: also read party addresses, line quantity and unit price (I-183), the
  reference date, the CEV (QR image, base64 PNG) and signature info (signed or not, signing
  time when present). All optional; parsing never fails because one of them is missing.
- **Quick entry**: a "Facture / Écriture" switch on the side column. "Facture" shows the
  rendered invoice, updating as you type; missing mentions appear as a short checklist. The
  totals card stays.
- **TEIF import**: "Voir la facture" on each review card opens the rendered invoice in a wide
  dialog (lines, addresses, TTN reference, CEV, signature status, XML download link).
- **Posted and draft entries from an invoice**: "Voir la facture" in the source note opens the
  same dialog, served by a new `GET /entries/:id/invoice`:
  - TEIF entries: re-parse the stored XML.
  - Quick entries: from the quick-entry input, now stored on the entry (`source_input` jsonb)
    when it is created; entries made before this change, or drafts edited in the general
    entry form, get a **reduced view** rebuilt from the journal lines, labelled as such.
- **Print**: the dialog's "Imprimer" prints only the invoice (`@media print`); browsers can
  save it as PDF.
- Light and dark themes; the invoice itself always renders on a white "paper" surface.

## Out of scope

- Issuing, numbering or sending sales invoices; server PDF export (Option C).
- Attaching scans or PDFs of supplier invoices, OCR (Option B).
- Quantity and unit price **input** on quick entry lines (shown only when the TEIF has them).
- Company address, phone, RIB or logo (seller block on sales shows name and MF only).
- Arabic shaping in PDF (HTML handles it with `dir="auto"`; there is no PDF).

## Decisions

- D1. One view-model in the domain package drives every preview, so the totals on the invoice
  are exactly the ones booked (`BuiltEntry.totals`, or the TEIF's own totals for imports).
- D2. HTML/CSS only, no PDF library; print via the browser.
- D3. For TEIF, display the supplier's printed totals; the booking's rounding line (if any) is
  not shown on the invoice.
- D4. The quick-entry input is stored as JSON on the entry at creation (`source_input`),
  validated with `QuickEntryInputSchema`; the generic draft update clears it, since the lines
  may no longer match.
- D5. The CEV is shown only if it decodes to a PNG under 200 KB (checked by magic bytes),
  rendered as an `<img>` from a data URI; anything else is ignored.
- D6. All text from invoices is rendered as React text (never raw HTML); names use
  `dir="auto"`.
- D7. Amounts: `Money` and `formatAmount` only; quantities shown as parsed (3 decimals trimmed).
- D8. Defaults taken at the brainstorm gate: no quantity/unit price input, no company address.

## Risks and mitigations

- Old entries can't be re-rendered faithfully → reduced view from journal lines, with a note.
- Supplier XML varies → every new TEIF field optional, covered by the three existing fixtures
  plus one without addresses or quantities.
- Side column too narrow for an invoice → the invoice scales to the column (compact layout) and
  the dialog shows it full size; quick entry gets an "Agrandir" button that opens the dialog.
- Scope creep into invoicing → the component is read-only and titled "Aperçu de contrôle".

## Open questions

- None blocking. Worth confirming with the accountant later: whether the missing-mentions
  checklist should block posting (planned: warning only).
