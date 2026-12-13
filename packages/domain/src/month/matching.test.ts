import { describe, expect, it } from 'vitest';
import { matchCertificates, type CertificateRecord, type RsSale } from './matching.js';

const sale = (entryId: string, partnerId: string, amount: string): RsSale => ({
  entryId,
  partnerId,
  partnerName: partnerId === 'A' ? 'Client A' : 'Client B',
  date: '2026-11-10',
  amount,
});
const cert = (
  id: string,
  partnerId: string,
  amount: string,
  entryId: string | null = null,
): CertificateRecord => ({
  id,
  partnerId,
  payerName: partnerId === 'A' ? 'Client A' : 'Client B',
  amount,
  entryId,
});

describe('matching RS certificates with the RS booked on sales', () => {
  it('U-814 an exact amount for the same customer is certified', () => {
    const r = matchCertificates([sale('s1', 'A', '15.000')], [cert('c1', 'A', '15.000')]);
    expect(r.lines).toEqual([
      expect.objectContaining({ entryId: 's1', status: 'certified', certificateIds: ['c1'] }),
    ]);
    expect(r.orphans).toEqual([]);
  });

  it('U-815 RS booked with no certificate is missing', () => {
    const r = matchCertificates([sale('s1', 'A', '15.000')], []);
    expect(r.lines[0]).toMatchObject({ entryId: 's1', status: 'missing', certificateIds: [] });
  });

  it('U-816 different amounts are a mismatch, with both amounts', () => {
    const r = matchCertificates([sale('s1', 'A', '15.000')], [cert('c1', 'A', '12.000')]);
    expect(r.lines[0]).toMatchObject({
      status: 'mismatch',
      bookedAmount: '15.000',
      certifiedAmount: '12.000',
      certificateIds: ['c1'],
    });
    expect(r.orphans).toEqual([]);
  });

  it('U-817 a certificate for a customer with no sale is an orphan', () => {
    const r = matchCertificates([], [cert('c1', 'B', '8.000')]);
    expect(r.lines).toEqual([]);
    expect(r.orphans.map((c) => c.id)).toEqual(['c1']);
  });

  it('U-818 equal candidates with fewer certificates stay ambiguous, nothing is linked', () => {
    const r = matchCertificates(
      [sale('s1', 'A', '15.000'), sale('s2', 'A', '15.000')],
      [cert('c1', 'A', '15.000')],
    );
    expect(r.lines.map((l) => l.status)).toEqual(['ambiguous', 'ambiguous']);
    expect(r.lines[0]!.candidateEntryIds).toEqual(['s1', 's2']);
    expect(r.lines[0]!.certificateIds).toEqual([]);
  });

  it('two equal sales and two equal certificates are all certified', () => {
    const r = matchCertificates(
      [sale('s1', 'A', '15.000'), sale('s2', 'A', '15.000')],
      [cert('c1', 'A', '15.000'), cert('c2', 'A', '15.000')],
    );
    expect(r.lines.map((l) => l.status)).toEqual(['certified', 'certified']);
  });

  it('a certificate explicitly linked to a sale pairs with it first', () => {
    const r = matchCertificates(
      [sale('s1', 'A', '15.000'), sale('s2', 'A', '15.000')],
      [cert('c1', 'A', '15.000', 's2')],
    );
    expect(r.lines.find((l) => l.entryId === 's2')).toMatchObject({ status: 'certified' });
    expect(r.lines.find((l) => l.entryId === 's1')).toMatchObject({ status: 'missing' });
  });

  it('a linked certificate whose sale is gone is an orphan', () => {
    const r = matchCertificates([], [cert('c1', 'A', '15.000', 'sX')]);
    expect(r.orphans.map((c) => c.id)).toEqual(['c1']);
  });

  it('customers are matched separately', () => {
    const r = matchCertificates(
      [sale('s1', 'A', '15.000'), sale('s2', 'B', '15.000')],
      [cert('c1', 'B', '15.000')],
    );
    expect(r.lines.find((l) => l.entryId === 's1')!.status).toBe('missing');
    expect(r.lines.find((l) => l.entryId === 's2')!.status).toBe('certified');
  });
});
