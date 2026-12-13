/**
 * The month as a checklist: four slots (purchases, sales, certificates, bank statement) and what
 * still blocks calling the month complete. Pure: the API gathers the counts, this decides.
 */
export type SlotState = 'ok' | 'missing' | 'todo';

export interface MonthChecklistInput {
  postedPurchases: number;
  postedSales: number;
  /** Documents of the month still in the inbox (not booked). `foreign` are counted apart. */
  inbox: { purchases: number; sales: number; foreign: number };
  /** Draft entries dated in the month. */
  drafts: number;
  /** The comparison of RS booked on sales with the certificates received. */
  rs: { certified: number; missing: number; mismatch: number; ambiguous: number; orphans: number };
  statements: number;
  /** Posted purchases of the month with no document attached. */
  purchasesWithoutDocument?: number;
}

export type GapCode =
  | 'INBOX'
  | 'FOREIGN_WITHOUT_DINAR'
  | 'DRAFTS'
  | 'CERTIFICATE_MISSING'
  | 'CERTIFICATE_MISMATCH'
  | 'CERTIFICATE_AMBIGUOUS'
  | 'PURCHASE_WITHOUT_DOCUMENT'
  | 'STATEMENT_MISSING';

export interface MonthChecklist {
  slots: {
    purchases: { state: SlotState; count: number };
    sales: { state: SlotState; count: number };
    certificates: { state: SlotState; count: number };
    statement: { state: SlotState; count: number };
  };
  blockers: { inbox: number; drafts: number; foreignWithoutDinar: number };
  /** Everything that keeps the month from being complete, in a fixed order. */
  gaps: { code: GapCode; count: number }[];
  ready: boolean;
}

export function monthChecklist(i: MonthChecklistInput): MonthChecklist {
  const inbox = i.inbox.purchases + i.inbox.sales;
  const certState: SlotState =
    i.rs.missing > 0 ? 'missing' : i.rs.mismatch + i.rs.ambiguous > 0 ? 'todo' : 'ok';
  const slots: MonthChecklist['slots'] = {
    purchases: {
      state: i.inbox.purchases > 0 || (i.purchasesWithoutDocument ?? 0) > 0 ? 'todo' : 'ok',
      count: i.postedPurchases,
    },
    sales: {
      state: i.inbox.sales > 0 || i.inbox.foreign > 0 ? 'todo' : 'ok',
      count: i.postedSales,
    },
    certificates: { state: certState, count: i.rs.certified },
    statement: { state: i.statements > 0 ? 'ok' : 'missing', count: i.statements },
  };
  const candidates: { code: GapCode; count: number }[] = [
    { code: 'INBOX', count: inbox },
    { code: 'FOREIGN_WITHOUT_DINAR', count: i.inbox.foreign },
    { code: 'DRAFTS', count: i.drafts },
    { code: 'PURCHASE_WITHOUT_DOCUMENT', count: i.purchasesWithoutDocument ?? 0 },
    { code: 'CERTIFICATE_MISSING', count: i.rs.missing },
    { code: 'CERTIFICATE_MISMATCH', count: i.rs.mismatch },
    { code: 'CERTIFICATE_AMBIGUOUS', count: i.rs.ambiguous },
    { code: 'STATEMENT_MISSING', count: i.statements > 0 ? 0 : 1 },
  ];
  const gaps = candidates.filter((g) => g.count > 0);
  return {
    slots,
    blockers: { inbox, drafts: i.drafts, foreignWithoutDinar: i.inbox.foreign },
    gaps,
    ready: gaps.length === 0,
  };
}
