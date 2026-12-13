import { describe, expect, it } from 'vitest';
import type { DocumentSuggestions } from '../schemas/documents.js';
import { categoryOfAccount, resolveCategory } from './categories.js';
import { buildProposal, type ProposalPartner } from './proposal.js';

const accounts = [
  '604',
  '606',
  '613',
  '615',
  '616',
  '622',
  '626',
  '6251',
  '6257',
  '705',
  '707',
].map((code) => ({ id: `a${code}`, code, archivedAt: null as string | null }));
const system = { DEFAULT_EXPENSE: 'a604', DEFAULT_REVENUE: 'a705' };
const ctx = { accounts, system };

const partner = (over: Partial<ProposalPartner> = {}): ProposalPartner => ({
  id: 'p1',
  kind: 'supplier',
  name: 'Tunisie Télécom',
  matriculeFiscal: '1111111A/A/M/000',
  defaultAccountId: 'a626',
  defaultTaxCode: 'TVA19',
  rsCode: null,
  ...over,
});

describe('owner categories', () => {
  it('U-701 a category resolves to its chart account', () => {
    expect(resolveCategory('FOURNITURES', ctx)).toEqual({ accountId: 'a606', fallback: false });
  });

  it('U-702 a missing or archived account falls back to the default', () => {
    expect(resolveCategory('BANQUE', ctx)).toEqual({ accountId: 'a604', fallback: true });
    const archived = accounts.map((a) =>
      a.code === '613' ? { ...a, archivedAt: '2027-01-01' } : a,
    );
    expect(resolveCategory('LOYER', { accounts: archived, system })).toEqual({
      accountId: 'a604',
      fallback: true,
    });
  });

  it('U-703 an account maps back to its category', () => {
    expect(categoryOfAccount('a626', 'purchase', ctx)).toBe('TELECOM');
    expect(categoryOfAccount('a604', 'purchase', ctx)).toBe('LOGICIELS');
    expect(categoryOfAccount('a705', 'sale', ctx)).toBe('PRESTATIONS');
    expect(categoryOfAccount('zzz', 'purchase', ctx)).toBeNull();
  });
});

const text = (over: DocumentSuggestions = {}): DocumentSuggestions => ({
  date: { value: '2027-03-02', text: 'Date : 02/03/2027' },
  totalTtc: { value: '120.000', text: 'Total TTC 120,000' },
  partnerMf: { value: '7654321CAM000', text: 'MF : 7654321C/A/M/000' },
  ...over,
});

describe('buildProposal', () => {
  it('U-704 from text suggestions only', () => {
    const p = buildProposal({ suggestions: text(), partner: null, ...ctx });
    expect(p.date).toMatchObject({ value: '2027-03-02', confidence: 'high', source: 'text' });
    expect(p.totalTtc).toMatchObject({ value: '120.000', confidence: 'high' });
    expect(p.partnerId).toBeNull();
    expect(p.missing).toEqual(['partnerName', 'reference']);
    expect(p.ready).toBe(false);
  });

  it('U-705 a known supplier brings category, rate and withholding', () => {
    const p = buildProposal({
      suggestions: text(),
      partner: partner({ rsCode: 'RS_HON_3' }),
      ...ctx,
    });
    expect(p.partnerId).toBe('p1');
    expect(p.partnerName).toMatchObject({ value: 'Tunisie Télécom', source: 'memory' });
    expect(p.categoryCode).toBe('TELECOM');
    expect(p.accountId).toMatchObject({ value: 'a626', confidence: 'medium', source: 'memory' });
    expect(p.taxCode).toMatchObject({ value: 'TVA19', confidence: 'medium', source: 'memory' });
    expect(p.rsCode).toBe('RS_HON_3');
  });

  it('U-706 memory never overrides totals or dates', () => {
    const p = buildProposal({ suggestions: text(), partner: partner(), ...ctx });
    expect(p.totalTtc?.value).toBe('120.000');
    expect(p.date?.value).toBe('2027-03-02');
  });

  it('U-707 AI values keep their confidence; low ones are unsure', () => {
    const p = buildProposal({
      suggestions: {
        date: { value: '2027-03-02', text: '02/03', confidence: 'medium', source: 'ai' },
        totalTtc: { value: '12.500', text: '12,500', confidence: 'low', source: 'ai' },
        partnerName: {
          value: 'Café des Arts',
          text: 'CAFÉ DES ARTS',
          confidence: 'high',
          source: 'ai',
        },
        reference: { value: '004512', text: 'Ticket 004512', confidence: 'high', source: 'ai' },
      },
      partner: null,
      ...ctx,
    });
    expect(p.date).toMatchObject({ confidence: 'medium', source: 'ai' });
    expect(p.totalTtc).toMatchObject({ confidence: 'low' });
    expect(p.unsure).toEqual(['totalTtc']);
    expect(p.ready).toBe(false);
  });

  it('U-708 a text-layer value wins over the AI reading', () => {
    const p = buildProposal({
      suggestions: text({
        partnerMf: { value: '7654321CAM000', text: 'MF', confidence: 'high', source: 'text' },
      }),
      partner: null,
      ...ctx,
    });
    expect(p.partnerMf).toMatchObject({ value: '7654321CAM000', source: 'text' });
  });

  it('U-709 defaults when nothing is known', () => {
    const p = buildProposal({ suggestions: {}, partner: null, ...ctx });
    expect(p.kind).toBe('purchase');
    expect(p.taxCode).toMatchObject({ value: 'TVA19', source: 'default' });
    expect(p.categoryCode).toBe('LOGICIELS');
    expect(p.accountId).toMatchObject({ value: 'a604', source: 'default' });
    expect(p.stamp).toMatchObject({ value: false, source: 'default' });
    expect(p.missing).toEqual(['partnerName', 'date', 'reference', 'totalTtc']);
  });

  it('U-710 ready for one tap when everything required is there and sure', () => {
    const p = buildProposal({
      suggestions: text({
        reference: { value: 'F-77', text: 'Facture n° F-77' },
        notes: ['TOTALS_WITH_STAMP'],
      }),
      partner: partner(),
      ...ctx,
    });
    expect(p.stamp).toMatchObject({ value: true, confidence: 'high' });
    expect(p.missing).toEqual([]);
    expect(p.ready).toBe(true);
    // A missing reference alone still allows one tap: the ticket reference is built.
    const ticket = buildProposal({ suggestions: text(), partner: partner(), ...ctx });
    expect(ticket.missing).toEqual(['reference']);
    expect(ticket.ready).toBe(true);
  });

  it('a client gives a sale; mixed rates leave the rate to choose', () => {
    const p = buildProposal({
      suggestions: text({ notes: ['MIXED_RATES'] }),
      partner: partner({ kind: 'client', defaultAccountId: null, defaultTaxCode: null }),
      ...ctx,
    });
    expect(p.kind).toBe('sale');
    expect(p.categoryCode).toBe('PRESTATIONS');
    expect(p.taxCode).toBeNull();
    expect(p.missing).toContain('taxCode');
    expect(p.ready).toBe(false);
  });
});
