import { describe, expect, it } from 'vitest';
import { portfolioStatus } from './portfolio.js';
import { CreateClientInputSchema } from './schemas/firms.js';
import type { Dashboard } from './schemas/dashboard.js';

const base: Dashboard = {
  today: '2026-12-05',
  hasCurrentFiscalYear: true,
  drafts: 0,
  teifPending: 0,
  bankAccounts: [],
  declaration: {
    month: '2026-11',
    dueDate: '2026-12-28',
    daysLeft: 23,
    status: 'open',
    draftCount: 0,
    earlierOpenMonths: [],
    warnings: 0,
  },
  figures: { bank: null, cash: null, clients: null, suppliers: null, taxes: null },
};
const decl = (d: Partial<Dashboard['declaration']>): Dashboard => ({
  ...base,
  declaration: { ...base.declaration, ...d },
});

describe('portfolioStatus', () => {
  it('U-401 a locked month is declared', () => {
    expect(portfolioStatus(decl({ status: 'locked' }))).toEqual({
      status: 'declared',
      month: '2026-11',
      draftCount: 0,
      earlierOpenMonths: [],
      warnings: 0,
    });
  });

  it('U-402 drafts in the month block it', () => {
    expect(portfolioStatus(decl({ draftCount: 2 }))).toMatchObject({
      status: 'blocked',
      draftCount: 2,
    });
    expect(portfolioStatus(decl({ earlierOpenMonths: ['2026-10'] }))).toMatchObject({
      status: 'blocked',
      earlierOpenMonths: ['2026-10'],
    });
  });

  it('U-403 VAT warnings block it too', () => {
    expect(portfolioStatus(decl({ warnings: 1 }))).toMatchObject({
      status: 'blocked',
      warnings: 1,
    });
  });

  it('U-404 ready within 10 days, otherwise to do', () => {
    expect(portfolioStatus(decl({ daysLeft: 8 })).status).toBe('ready');
    expect(portfolioStatus(decl({ daysLeft: 20 })).status).toBe('todo');
  });

  it('U-405 no fiscal year for the month', () => {
    expect(portfolioStatus(decl({ status: 'none' })).status).toBe('no_year');
  });
});

describe('CreateClientInputSchema', () => {
  it('U-406 normalises the MF and bounds the year', () => {
    expect(
      CreateClientInputSchema.parse({
        name: 'Société Dar El Kitab',
        matriculeFiscal: '1234567/a/a/m/000',
        fiscalYear: 2027,
      }),
    ).toEqual({ name: 'Société Dar El Kitab', matriculeFiscal: '1234567AAM000', fiscalYear: 2027 });
    expect(
      CreateClientInputSchema.safeParse({
        name: 'X SARL',
        matriculeFiscal: 'abc',
        fiscalYear: 2027,
      }).success,
    ).toBe(false);
    expect(
      CreateClientInputSchema.safeParse({
        name: 'X SARL',
        matriculeFiscal: '1234567AAM000',
        fiscalYear: 1999,
      }).success,
    ).toBe(false);
  });
});
