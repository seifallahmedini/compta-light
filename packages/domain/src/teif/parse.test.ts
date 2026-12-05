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
        address: 'Route de la Marsa, 2045 Tunis',
      },
      buyer: { identifier: '7654321CAM000', identifierType: 'I-01', name: 'TITANCORE SUARL' },
      lines: [
        {
          label: 'Réparation carrosserie Hyundai i20',
          ht: '60852.101',
          taxCode: 'TVA19',
          rateBp: 1900,
          quantity: '1',
          unitPrice: '60852.101',
        },
        {
          label: 'Débours carte grise',
          ht: '535.000',
          taxCode: 'TVA0',
          rateBp: 0,
          quantity: '1', // no unit price (I-183) on this line in the file
        },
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
      referenceDate: '2027-01-15T10:32',
      cev: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      signed: true,
      signingTime: null,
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

  describe('extra fields for the invoice preview', () => {
    it('U-121 party addresses (several address lines joined)', () => {
      const xml = fixture('v188-simple.xml').replace(
        '<Country codeList="ISO_3166-1">TN</Country>',
        '<Street>Zone industrielle</Street><CityName>La Marsa</CityName><PostalCode>2045</PostalCode><Country codeList="ISO_3166-1">TN</Country>',
      );
      expect(parseTeif(xml).supplier.address).toBe(
        'Route de la Marsa, 2045 Tunis, Zone industrielle, 2045 La Marsa',
      );
    });

    it('U-122 quantity (comma or point, trailing zeros dropped) and unit price', () => {
      const xml = fixture('v188-simple.xml').replace(
        '<Quantity measurementUnit="UNIT">1.000</Quantity>',
        '<Quantity measurementUnit="UNIT">2,500</Quantity>',
      );
      const line = parseTeif(xml).lines[0]!;
      expect(line.quantity).toBe('2.5');
      expect(line.unitPrice).toBe('60852.101');
    });

    it('U-123 the CEV is kept only if it is a PNG of at most 200 KB', () => {
      const cev = (v: string) =>
        parseTeif(
          fixture('v188-simple.xml').replace(
            /<ReferenceCEV>[^<]*<\/ReferenceCEV>/,
            `<ReferenceCEV>${v}</ReferenceCEV>`,
          ),
        ).cev;
      expect(
        cev(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
        ),
      ).toMatch(/^iVBORw0KGgo/);
      expect(cev('PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+')).toBeNull(); // "<svg onload=alert(1)>"
      expect(cev('pas du base64 !')).toBeNull();
      expect(cev('iVBORw0KGgo' + 'A'.repeat(280_000))).toBeNull();
    });

    it('U-124 optional fields absent: parsing still succeeds', () => {
      const inv = parseTeif(fixture('v188-minimal.xml'));
      expect(inv.supplier.address).toBeUndefined();
      expect(inv.lines[0]).toEqual({
        label: 'Réparation carrosserie Hyundai i20',
        ht: '60852.101',
        taxCode: 'TVA19',
        rateBp: 1900,
      });
      expect(inv).toMatchObject({
        ttnRef: null,
        referenceDate: null,
        cev: null,
        signed: false,
        signingTime: null,
      });
      expect(inv.totalTtc).toBe('72950.000');
    });

    it('signing time from a XAdES signature', () => {
      const xml = fixture('v188-simple.xml').replace(
        '</ds:SignatureValue>',
        '</ds:SignatureValue><ds:Object><xades:QualifyingProperties xmlns:xades="http://uri.etsi.org/01903/v1.3.2#"><xades:SignedProperties><xades:SignedSignatureProperties><xades:SigningTime>2027-01-15T09:58:12Z</xades:SigningTime></xades:SignedSignatureProperties></xades:SignedProperties></xades:QualifyingProperties></ds:Object>',
      );
      expect(parseTeif(xml).signingTime).toBe('2027-01-15T09:58:12Z');
    });
  });
});
