# Research: RS rates (open question 3) and TEIF format (open question 4)

Done on 2026-12-05 because no accountant answer or sample invoices were available yet.
Both answers are **assumptions to confirm**; the code makes them easy to change.

## Q3: retenue à la source rates

Code de l'IRPP et de l'IS, art. 52, as set by the 2021 finance law. Several 2026 guides state
the 2026 finance law did not change them. Seeded in `packages/domain/src/tax.ts` (`TAX_RATES`).

| Code         | Rate  | Applies to                                                            |
| ------------ | ----- | --------------------------------------------------------------------- |
| RS_HON_3     | 3 %   | Honoraires paid to companies and to individuals under the real regime |
| RS_HON_10    | 10 %  | Honoraires paid to individuals under the flat-rate regime             |
| RS_COM_10    | 10 %  | Commissions, courtages, non-commercial activities                     |
| RS_LOY_10    | 10 %  | Rent of buildings and fonds de commerce                               |
| RS_LOY_HOT_5 | 5 %   | Hotel rent (companies and real-regime individuals)                    |
| RS_ACH_1     | 1 %   | Purchases over 1 000 DT TTC from a company at the standard IS rate    |
| RS_ACH_15    | 1.5 % | Same, from individuals, partnerships or companies at IS 35 %          |
| RS_ACH_05    | 0.5 % | Same, from companies at IS 10 % (or two-thirds deduction)             |
| RS_ART_5     | 5 %   | Artists and copyright                                                 |

Decisions to confirm:

- RS is computed on the amount paid including VAT (TTC), **excluding the timbre fiscal**.
- Out of scope: RS on TVA (25 %, public bodies only), non-residents (15 %+), salaries, capital income.
- Guides disagree on a few labels (some low-quality pages give 10/15 %); the figures above are
  the ones shared by the more detailed sources, which follow the art. 52 structure.

Sources: finco.tn "Retenue à la source en Tunisie : tous les taux applicables en 2026";
efacturetn.com "Certificat de retenue à la source"; gastevo.com "Retenue à la source en
Tunisie : taux 2026 et calcul"; hesabi.tn "TEJ Tunisie 2026".

## Q4: TEIF invoice format

No real El Fatoora invoices were available. The parser follows:

- the official TTN schema `facture_INVOIC_V1.8.8_withoutSig.xsd` (no namespace; root `TEIF`
  with `version` in 1.8.1…1.8.8 and `controlingAgency`), as redistributed byte-for-byte in the
  MIT projects `ayoubgaouet/tn-einvoice-validator` and `iheblaswd/teif-checker`;
- the code lists of the Guide d'implémentation TEIF V2.0, as encoded in that validator.

Codes used:

- Document type (`Bgm/DocumentType@code`): I-11 facture, I-12 avoir, I-13 note d'honoraires.
- Dates (`Dtm/DateText@functionCode`): I-31 issue date; format `ddMMyy`.
- Partners (`PartnerDetails@functionCode`): I-62 supplier, I-64 client; `PartnerIdentifier@type`
  I-01 = matricule fiscal (13 characters, no separators).
- Amounts (`Moa@amountTypeCode`): I-171 line HT, I-176 invoice HT, I-177 tax base, I-178 tax
  amount, I-180 invoice TTC, I-181 total taxes.
- Taxes (`TaxTypeName@code`): I-1601 droit de timbre, I-1602 TVA, I-1603 other (FODEC…),
  I-1604 retenue à la source (not accepted by schema 1.8.8).

Note: one blog article swaps I-1601 and I-1602; the validator's referential and its sample
invoice agree on I-1601 = timbre, I-1602 = TVA, which is what we use.

Matricule fiscal (XSD assertion and guide §5.2.1.1): 7 digits, a control letter (A–Z except
I, O, U), a VAT code (A, B, D, N, P; the guide adds F), a category (C, M, N, P; the guide adds
E for secondary establishments) and a 3-digit establishment number (000 unless category E).
We accept the guide's wider set, since it describes real identifiers.

Fixtures in `packages/domain/test/fixtures/teif/` are written by us from that schema; replace
or add real (anonymised) invoices when available.
