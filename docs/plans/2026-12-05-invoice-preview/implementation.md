# Implementation: invoice preview

Branch: `feature/invoice-preview`. One commit per step, tests first.

## Step 1: Amount in words (French, dinars and millimes) ✅

- Files: `packages/domain/src/amountInWords.ts`, `packages/domain/src/amountInWords.test.ts`, `packages/domain/src/index.ts`
- Change: `amountInWords(amount: string | Money): string`. Integer part → "dinar(s)", remainder →
  "millime(s)", French rules (vingt/cent plurals, "et un", hyphens, "mille" invariable,
  millions/milliards), zero → "zéro dinar", negatives prefixed "moins".
- Verify: domain unit tests.
- Tests: U-101 … U-106

## Step 2: Invoice view-model from quick entry ✅

- Files: `packages/domain/src/invoiceView.ts` (+ test), `packages/domain/src/index.ts`
- Change: `InvoiceView` type, `invoiceViewFromQuick(input, built, { company, partner })`: seller /
  buyer by kind (sale: company sells; purchase: partner sells), lines from input (label or
  account label passed in), totals from `built.totals` (HT, TVA per rate, stamp, TTC, RS, net),
  words from step 1, `missingMentions`.
- Verify: unit tests.
- Tests: U-111 … U-117

## Step 3: TEIF parser reads the extra fields ✅

- Files: `packages/domain/src/teif/types.ts`, `parse.ts`, `parse.test.ts`, new fixture
  `packages/domain/test/fixtures/teif/v188-minimal.xml` (no addresses, no quantities, no CEV)
- Change: `TeifParty.address`, `TeifLine.quantity` / `unitPrice`, `TeifInvoice.referenceDate`,
  `cev` (base64 PNG or null, D5), `signingTime`. All optional.
- Verify: unit tests on the four fixtures; existing TEIF tests unchanged.
- Tests: U-121 … U-125

## Step 4: Invoice view-model from TEIF ✅

- Files: `packages/domain/src/invoiceView.ts` (+ test)
- Change: `invoiceViewFromTeif(invoice)`: supplier sells, buyer buys, title from document type
  (I-11 Facture, I-12 Avoir…), lines with quantity/unit price, TVA from the invoice's summary,
  FODEC as other taxes, TTN reference, CEV, signature; printed totals (D3).
- Verify: unit tests on fixtures.
- Tests: U-131 … U-134

## Step 5: `<InvoiceDocument>` component ✅

- Files: `apps/web/src/components/invoice/InvoiceDocument.tsx` (+ test), styles in
  `apps/web/src/styles/global.css`, strings in `apps/web/src/i18n/fr.ts` (`invoice` section)
- Change: renders an `InvoiceView` as a paper invoice (header with title/number/date, seller and
  buyer blocks, lines table, TVA table, totals with stamp, TTC, RS and net, amount in words,
  TTN reference + CEV + signature when present, "Aperçu de contrôle" label). Props:
  `compact` (side column), `reduced` note. White paper in both themes; print rules.
- Verify: web tests (roles, text, no HTML injection).
- Tests: W-141 … W-145

## Step 6: Quick entry shows the invoice while typing ✅

- Files: `apps/web/src/pages/entries/QuickEntryPage.tsx`, test `quick.test.tsx`, CSS, fr.ts
- Change: "Facture | Écriture" switch (radio group) on the side column; "Facture" renders
  `<InvoiceDocument compact>` from `invoiceViewFromQuick` (company from `/company`, partner from
  the picker); missing mentions as a short list; "Agrandir" opens it in the `Modal`.
- Verify: web tests; e2e quick entry still passes.
- Tests: W-151 … W-154

## Step 7: TEIF import card "Voir la facture" ✅

- Files: `apps/web/src/pages/imports/ImportInvoicesPage.tsx`, test `imports.test.tsx`, fr.ts
- Change: button on each review card opens a wide `Modal` with `<InvoiceDocument>` from
  `invoiceViewFromTeif(preview.invoice)`, plus "Imprimer" and "Télécharger le XML".
- Verify: web tests.
- Tests: W-161 … W-162

## Step 8: Store the quick-entry input on the entry ✅

- Files: `apps/api/src/db/schema/ledger.ts`, new migration `00xx_entry_source_input.sql`,
  `apps/api/src/modules/entries/quick.ts`, `entries/routes.ts` (draft update clears it),
  test `apps/api/test/quick-entry.test.ts`
- Change: `journal_entries.source_input jsonb` (nullable; immutable once posted like the rest);
  set from the validated input when a quick entry or a TEIF draft is created; set to null by the
  generic draft update.
- Verify: integration tests.
- Tests: I-171 … I-173

## Step 9: `GET /entries/:id/invoice` ✅

- Files: `apps/api/src/modules/entries/invoice.ts`, `entries/routes.ts`, domain schema
  `InvoiceViewSchema` (+ response), test `apps/api/test/entry-invoice.test.ts`
- Change: returns `{ view, source: 'teif' | 'quick' | 'reduced' }`: TEIF → re-parse the stored
  XML; quick with `source_input` → rebuild with `buildQuickEntry` + partner + company; otherwise
  a reduced view from the journal lines (labels, HT by tax code, TVA, TTC from the partner line).
  404 for entries that are not invoices; RLS keeps other tenants out.
- Verify: integration tests.
- Tests: I-181 … I-185

## Step 10: "Voir la facture" from an entry ✅

- Files: `apps/web/src/pages/entries/SourceNote.tsx`, `PostedEntry.tsx` / `EntryForm.tsx` as
  needed, `entries/queries.ts`, test `entries.test.tsx`, fr.ts
- Change: button in the source note (TEIF and quick entries) loading `/entries/:id/invoice` into
  the wide `Modal` with `<InvoiceDocument>`; reduced view shows its note; "Imprimer".
- Verify: web tests.
- Tests: W-191 … W-193

## Step 11: End-to-end and screenshots ✅

- Files: `e2e/tests/invoice-preview.spec.ts`, `e2e/tests/screenshots.spec.ts`
- Change: e2e: type a purchase and see the invoice update; import a TEIF and open its invoice;
  open it again from the posted entry. Screenshots (light and dark): quick entry with the
  invoice, the TEIF invoice dialog, the reduced view.
- Verify: `pnpm test:e2e`; screenshots reviewed.
- Tests: E-201 … E-202
