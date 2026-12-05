# Brainstorm: improve the invoice experience by adding a preview

## Goal

Let the owner and the accountant **see the invoice as a document** while they work with it,
not only the journal lines it turns into:

- while typing a sale or purchase invoice ("Facture saisie"), to check it against the paper one;
- while reviewing an imported El Fatoora (TEIF) invoice, before booking it;
- later, from a posted entry ("Voir la facture"), to answer "what was this invoice?".

The plan keeps **issuing sales invoices / PDF invoicing out of scope** (plan.md:38-39), so the
preview is a **control view of an invoice being booked**, not an invoicing feature.

## Context from the codebase

- **Quick entry** (`apps/web/src/pages/entries/QuickEntryPage.tsx`): form on the left, a sticky
  22rem side column with two live cards, totals (`.totals-list`) and "Écriture générée"
  (`.preview-table`). `buildQuickEntry` (`packages/domain/src/templates.ts`) runs in the browser
  and on the server; `BuiltEntry.totals` already has HT, TVA per rate, timbre, TTC, RS, net.
  Captured: kind, date, reference, partner (name, MF, **address**), lines (account, label, HT,
  TVA code), stamp, RS code, printed TTC. **No quantity, unit price or due date.**
- **Saved quick entries keep only the journal entry** (+ `source_type`, `source_ref`); the raw
  input (stamp flag, RS code, per-line split) is not stored, and `source_ref` isn't exposed in
  `EntrySchema`. An invoice view of a saved quick entry needs either a rebuild from entry lines
  (lossy) or storing the input.
- **TEIF import** (`packages/domain/src/teif/*`, `apps/api/src/modules/imports/teif.ts`,
  `ImportInvoicesPage.tsx`): the original XML is kept (`imports.content`). Parsed today: number,
  date, supplier/buyer MF + name, line label + HT + rate, TVA summary, FODEC, stamp, totals,
  TTN ref, signed flag. **Ignored but present**: addresses, quantities, unit prices (I-183),
  reference date, CEV/QR. The review card shows totals and the entry, **never the invoice lines**.
- **Posted entries** link back through `SourceNote.tsx` (TEIF: "download the XML"; quick: text).
- **PDF**: pdfmake on the server, Helvetica only, URL and file access denied; `reportDocument`
  is report-shaped (needs a range). Company data is **name + MF only** (no address/RIB/logo).
- Patterns to reuse: `.card`, `.preview-table`, `.ic-*` cards, the sticky side panel of
  `MatchPanel`, `Modal` (focus trap), `Loading`, `Money`/`formatAmount` (never floats), fr.ts
  sections, `@media print` rules. Tests: `quick.test.tsx`, `imports.test.tsx`, e2e
  `quick-entry.spec.ts`, `teif-import.spec.ts`, screenshots spec.

## Outside research

- **Document next to the form is the bookkeeping standard**: Odoo's `attachment_preview` shows
  the PDF beside the form ([Odoo apps](https://apps.odoo.com/apps/modules/18.0/attachment_preview));
  Xero users find the stacked layout fiddly and ask for a split view, which Xero says is coming
  ([Xero ideas](https://productideas.xero.com/forums/939198-for-small-businesses/suggestions/48774368-bills-display-attached-invoice-to-the-left-not-o));
  Pennylane starts from the uploaded document, with OCR pre-filling
  ([Pennylane](https://www.pennylane.com/fr/expert-comptable/saisie)).
- **Tunisian mentions** (Code de la TVA art. 18-II): date and number, client name/address/MF,
  supplier MF, item description and HT price, TVA rates and amounts; stamp duty 1 DT after TVA;
  "arrêtée la présente facture à la somme de…" is customary, not required
  ([hesabi.tn](https://hesabi.tn/outils/modele-facture-tunisie)).
- **TEIF has no official human rendering**: TTN signs it and adds a signed QR ("CEV"); each
  provider renders its own; no embedded PDF found
  ([EDICOM](https://edicomgroup.com/fr/blog/etat-facture-electronique-tunisie)). So "view the
  original" = our rendering of the XML + TTN ref + signature info + XML download.
- **Rendering**: an HTML/CSS invoice component is instant, accessible, prints with CSS and costs
  nothing in bundle size; client-side PDF libraries add ~800 KB+
  ([react-pdf #1891](https://github.com/diegomura/react-pdf/issues/1891)); a server PDF in an
  iframe suits saved invoices, not live typing. Keep HTML and any PDF on **one shared view-model**.
- **Uploaded documents** (if we attach scans): PDF.js ≥ 4.2.67 with eval off
  ([CVE-2024-4367](https://github.com/advisories/GHSA-wgrm-67xf-hhpq)), served with
  `nosniff` and a sandbox CSP; bytea in a separate `attachments` table is fine for an MVP
  ([PG wiki](https://wiki.postgresql.org/wiki/BinaryFilesInDB)).
- Pitfalls: amounts in words in French for dinars/millimes (write our own, test it); Arabic
  names need `dir="auto"` in HTML and a real font in PDF; repeat table headers on long invoices;
  stack panes as tabs on mobile.

## Options

### Option A: Rendered invoice preview (HTML), live while typing and for imports

- A shared `invoiceView()` in `packages/domain` turns a quick-entry input or a parsed TEIF
  invoice into one view-model (seller, buyer, number, dates, lines, TVA per rate, stamp, TTC,
  RS, net, amount in words, missing art. 18 mentions).
- An `<InvoiceDocument>` React component renders it like a paper invoice (print CSS included).
- **Quick entry**: a "Facture | Écriture" switch in the side column (or a wider split), updating
  as you type; flags what the paper invoice must show (e.g. client MF missing on a sale).
- **TEIF import**: "Voir la facture" on each card opens the rendered invoice with its lines,
  quantities, unit prices, addresses, TTN ref and signature status (parse the fields we ignore).
- **Posted entries**: "Voir la facture" in `SourceNote`, for TEIF (re-parse the stored XML) and
  for quick entries (store the input as JSON on the entry from now on).
- Pros: no new dependency, instant, accessible, fits the existing layout and tests; covers both
  flows and the "what was this invoice?" question. Cons: no scan of the real paper invoice; a
  re-rendered TEIF is our layout, not the supplier's.
- Effort: **M**.

### Option B: Attach the source document, shown next to the form

- Upload the supplier's PDF or photo on a quick entry (and keep it with the entry); split view:
  document on the left (PDF.js / image with zoom), form on the right; viewable later from the
  entry.
- Pros: the bookkeeping standard (Odoo, MYOB); the accountant checks against the real document;
  prepares OCR later. Cons: new storage table, upload limits, PDF.js viewer in the browser
  (bundle, security headers), mobile camera flow; doesn't help imported TEIF (no PDF in it).
- Effort: **L**.

### Option C: Option A plus a PDF of the rendered invoice

- Same view-model also drives a pdfmake document: "Aperçu PDF / Télécharger" on saved
  invoices (inline in an iframe), for sending to the accountant or archiving.
- Pros: exportable, matches the HTML. Cons: duplicates layout work; edges toward "PDF invoicing",
  which the plan keeps out of scope; Arabic names need an embedded font.
- Effort: **M+** on top of A.

## Risks

- Scope creep into issuing invoices (numbering, legal mentions as the seller): keep the preview
  read-only and labelled "aperçu de contrôle".
- Saved quick entries can't be re-rendered faithfully without storing their input: entries made
  before the change get a reduced view (from the journal lines).
- Parsing more TEIF fields: suppliers' XML varies; new fields must stay optional.
- Company address is missing, so the seller block on sales previews is thin until added.

## Open questions

1. Which matters most: checking while **typing** (A), checking **imported** e-invoices (A), or
   seeing the **real paper/PDF** next to the form (B)?
2. Should we add quantity and unit price to quick entry lines, or keep HT per line?
3. Add a company address (Paramètres) now, so sales previews have a full seller block?
4. Any need to export the preview as PDF (C), or is print-to-PDF from the browser enough?

## Recommendation (tentative)

**Option A**: it improves both invoice flows with no new dependency and reuses the live
computation that already exists, so it is the best value for the effort. Keep **B** (source
document attachments) as the next feature, since it needs storage and a viewer; add **C** only if
a downloadable PDF is really needed (browser print covers most uses). The user makes the call.
