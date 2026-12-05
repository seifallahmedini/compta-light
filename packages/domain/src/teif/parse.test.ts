import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseTeif, teifAmount } from './parse.js';
import { TeifError } from './types.js';

const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../../test/fixtures/teif/${name}`, import.meta.url)), 'utf8');

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return { code: (e as TeifError).code, message: (e as TeifError).message };
  }
  return null;
};

describe('TEIF parser', () => {
  it('U-023-01 reads a 1.8.8 invoice: supplier, number, date, lines, taxes, totals', () => {
    expect(parseTeif(fixture('v188-simple.xml'))).toEqual({
      version: '1.8.8',
      documentType: 'I-11',
      number: 'FA-2026-0417',
      date: '2027-01-15',
      supplier: {
        identifier: '1234567RAM000',
        identifierType: 'I-01',
        name: 'GARAGE AUTO LAC SARL',
      },
      buyer: { identifier: '7654321CAM000', identifierType: 'I-01', name: 'TITANCORE SUARL' },
      lines: [
        {
          label: 'Réparation carrosserie Hyundai i20',
          ht: '60852.101',
          taxCode: 'TVA19',
          rateBp: 1900,
        },
        { label: 'Débours carte grise', ht: '535.000', taxCode: 'TVA0', rateBp: 0 },
      ],
      taxes: [
        { code: 'TVA19', rateBp: 1900, base: '60852.101', amount: '11561.899' },
        { code: 'TVA0', rateBp: 0, base: '535.000', amount: '0.000' },
      ],
      otherTaxes: [],
      stamp: '1.000',
      totalHt: '61387.101',
      totalTtc: '72950.000',
      ttnRef: '0123456789012345678901234567',
      signed: true,
    });
  });

  it('U-023-02 a multi-rate invoice keeps each rate with its base, and FODEC apart', () => {
    const inv = parseTeif(fixture('v188-multirate.xml'));
    expect(inv.taxes).toEqual([
      { code: 'TVA19', rateBp: 1900, base: '10100.000', amount: '1919.000' },
      { code: 'TVA13', rateBp: 1300, base: '200.000', amount: '26.000' },
      { code: 'TVA7', rateBp: 700, base: '150.000', amount: '10.500' },
    ]);
    expect(inv.otherTaxes).toEqual([
      { name: 'FODEC', rateBp: 100, base: '10000.000', amount: '100.000' },
    ]);
    expect(inv).toMatchObject({
      number: '2027/00042',
      date: '2027-02-03',
      stamp: '1.000',
      totalTtc: '12406.500',
      ttnRef: null,
      signed: false,
    });
    expect(inv.supplier).toEqual({
      identifier: '0987654BAP000',
      identifierType: 'I-01',
      name: 'ÉQUIPEMENTS DU SAHEL SA',
    });
  });

  it('U-023-03 an earlier supported version (1.8.7, decimal commas) reads the same way', () => {
    const inv = parseTeif(fixture('v187-comma.xml'));
    expect(inv).toMatchObject({
      version: '1.8.7',
      number: 'FC-118',
      date: '2027-02-28',
      totalHt: '1000.000',
      totalTtc: '1191.000',
    });
    expect(inv.lines).toEqual([
      { label: 'Maintenance annuelle', ht: '1000.000', taxCode: 'TVA19', rateBp: 1900 },
    ]);
  });

  it('U-023-04 refuses an unsupported version', () => {
    const xml = fixture('v188-simple.xml').replace('version="1.8.8"', 'version="9.9"');
    expect(code(() => parseTeif(xml))).toMatchObject({ code: 'TEIF_UNSUPPORTED_VERSION' });
  });

  it('U-023-05 refuses broken XML, other XML, and DOCTYPE declarations with a reason', () => {
    expect(code(() => parseTeif('<TEIF version="1.8.8"><InvoiceBody></TEIF>'))).toMatchObject({
      code: 'TEIF_INVALID',
      message: expect.stringContaining('XML mal formé'),
    });
    expect(
      code(() => parseTeif('<?xml version="1.0"?><Invoice><ID>1</ID></Invoice>')),
    ).toMatchObject({
      code: 'TEIF_INVALID',
      message: expect.stringContaining('racine TEIF'),
    });
    const xxe =
      '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><TEIF version="1.8.8">&e;</TEIF>';
    expect(code(() => parseTeif(xxe))).toMatchObject({
      code: 'TEIF_INVALID',
      message: expect.stringContaining('DOCTYPE'),
    });
    const noTotal = fixture('v188-simple.xml').replace(
      'amountTypeCode="I-180"',
      'amountTypeCode="I-179"',
    );
    expect(code(() => parseTeif(noTotal))).toMatchObject({
      code: 'TEIF_INVALID',
      message: expect.stringContaining('I-180'),
    });
    const badDate = fixture('v188-simple.xml').replace('>150127<', '>310227<');
    expect(code(() => parseTeif(badDate))).toMatchObject({
      message: expect.stringContaining('date impossible'),
    });
  });

  it('U-023-06 refuses an invoice whose amounts do not add up', () => {
    const wrongTtc = fixture('v188-simple.xml').replace('>72950.000<', '>72951.000<');
    expect(code(() => parseTeif(wrongTtc))).toMatchObject({ code: 'TEIF_TOTALS_MISMATCH' });
    const wrongLine = fixture('v188-simple.xml').replace(
      '>535.000</Amount>\n            </Moa>\n          </MoaDetails>\n        </LinMoa>',
      '>536.000</Amount>\n            </Moa>\n          </MoaDetails>\n        </LinMoa>',
    );
    expect(wrongLine).not.toBe(fixture('v188-simple.xml'));
    expect(code(() => parseTeif(wrongLine))).toMatchObject({
      code: 'TEIF_TOTALS_MISMATCH',
      message: expect.stringContaining('somme des lignes'),
    });
  });

  it('rounds amounts with up to five decimals to the millime', () => {
    expect(teifAmount('10.12345')).toBe('10.123');
    expect(teifAmount('10.1235')).toBe('10.124');
    expect(teifAmount('1234,5')).toBe('1234.500');
    expect(teifAmount('-0.0005')).toBe('-0.001');
  });
});
