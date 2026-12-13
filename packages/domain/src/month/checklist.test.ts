import { describe, expect, it } from 'vitest';
import { monthChecklist, type MonthChecklistInput } from './checklist.js';

const complete = (over: Partial<MonthChecklistInput> = {}): MonthChecklistInput => ({
  postedPurchases: 4,
  postedSales: 3,
  inbox: { purchases: 0, sales: 0, foreign: 0 },
  drafts: 0,
  rs: { certified: 2, missing: 0, mismatch: 0, ambiguous: 0, orphans: 0 },
  statements: 1,
  ...over,
});

describe('month checklist', () => {
  it('U-809 is ready when everything is booked, certified and the statement is there', () => {
    const c = monthChecklist(complete());
    expect(c.ready).toBe(true);
    expect(c.slots.purchases).toEqual({ state: 'ok', count: 4 });
    expect(c.slots.sales).toEqual({ state: 'ok', count: 3 });
    expect(c.slots.certificates).toEqual({ state: 'ok', count: 2 });
    expect(c.slots.statement).toEqual({ state: 'ok', count: 1 });
    expect(c.gaps).toEqual([]);
  });

  it('U-810 an item left in the inbox blocks the month', () => {
    const c = monthChecklist(complete({ inbox: { purchases: 1, sales: 0, foreign: 0 } }));
    expect(c.ready).toBe(false);
    expect(c.blockers.inbox).toBe(1);
    expect(c.slots.purchases.state).toBe('todo');
    expect(c.slots.sales.state).toBe('ok');
    expect(c.gaps).toContainEqual({ code: 'INBOX', count: 1 });
  });

  it('U-811 a missing statement blocks the month', () => {
    const c = monthChecklist(complete({ statements: 0 }));
    expect(c.ready).toBe(false);
    expect(c.slots.statement.state).toBe('missing');
    expect(c.gaps).toContainEqual({ code: 'STATEMENT_MISSING', count: 1 });
  });

  it('U-812 draft entries block the month', () => {
    const c = monthChecklist(complete({ drafts: 1 }));
    expect(c.ready).toBe(false);
    expect(c.blockers.drafts).toBe(1);
    expect(c.gaps).toContainEqual({ code: 'DRAFTS', count: 1 });
  });

  it('U-813 foreign-currency items without a dinar amount are counted apart', () => {
    const c = monthChecklist(complete({ inbox: { purchases: 0, sales: 1, foreign: 1 } }));
    expect(c.blockers.foreignWithoutDinar).toBe(1);
    expect(c.blockers.inbox).toBe(1);
    expect(c.gaps).toContainEqual({ code: 'FOREIGN_WITHOUT_DINAR', count: 1 });
    expect(c.ready).toBe(false);
  });

  it('a missing, different or ambiguous certificate makes the certificates slot not ok', () => {
    expect(
      monthChecklist(complete({ rs: { ...complete().rs, missing: 1 } })).slots.certificates.state,
    ).toBe('missing');
    const mismatch = monthChecklist(complete({ rs: { ...complete().rs, mismatch: 1 } }));
    expect(mismatch.slots.certificates.state).toBe('todo');
    expect(mismatch.gaps).toContainEqual({ code: 'CERTIFICATE_MISMATCH', count: 1 });
    expect(
      monthChecklist(complete({ rs: { ...complete().rs, ambiguous: 2 } })).slots.certificates.state,
    ).toBe('todo');
  });

  it('U-819 a posted purchase with no document keeps the purchases slot open', () => {
    const c = monthChecklist(complete({ purchasesWithoutDocument: 2 }));
    expect(c.slots.purchases.state).toBe('todo');
    expect(c.gaps).toContainEqual({ code: 'PURCHASE_WITHOUT_DOCUMENT', count: 2 });
    expect(c.ready).toBe(false);
  });

  it('a month with no RS sale needs no certificate', () => {
    const c = monthChecklist(
      complete({ rs: { certified: 0, missing: 0, mismatch: 0, ambiguous: 0, orphans: 0 } }),
    );
    expect(c.slots.certificates.state).toBe('ok');
    expect(c.ready).toBe(true);
  });
});
