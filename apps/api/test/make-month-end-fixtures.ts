/**
 * Writes the bank statement of the month-end golden dataset (e2e/fixtures/month-end).
 * Run once after changing the scenario: `pnpm --filter @compta/api exec tsx test/make-month-end-fixtures.ts`.
 * Everything is fictitious; see the folder's README.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { biatPdf } from './biat-pdf.js';

const out = (name: string) =>
  fileURLToPath(new URL(`../../../e2e/fixtures/month-end/${name}`, import.meta.url));

const pdf = await biatPdf({
  from: '01/01/2027',
  to: '31/01/2027',
  openingDate: '31/12/2026',
  opening: '100 000,000',
  closing: '31 787,200',
  lines: [
    {
      date: '12/01/2027',
      label: 'VIR RECU DAR EL KITAB',
      ref: 'VR27012000000101',
      value: '12/01/2027',
      credit: '4 761,000',
    },
    {
      date: '18/01/2027',
      label: 'VIR EMIS GARAGE AUTO LAC',
      ref: 'VE27018000000102',
      value: '18/01/2027',
      debit: '72 950,000',
    },
    {
      date: '31/01/2027',
      label: 'COMMISSION TENUE DE COMPTE',
      ref: 'CM27031000000103',
      value: '31/01/2027',
      debit: '23,800',
    },
  ],
});
writeFileSync(out('releve-biat-2027-01.pdf'), pdf);
console.log('releve-biat-2027-01.pdf written');
