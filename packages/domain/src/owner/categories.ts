/**
 * The owner's categories, in plain words, each mapped to a chart account by code. A category
 * whose account is missing or archived in the company's chart falls back to the default
 * expense or revenue account. The accountant can still choose any account per entry or
 * per supplier.
 */
export type OwnerCategoryCode =
  | 'FOURNITURES'
  | 'TELECOM'
  | 'LOYER'
  | 'DEPLACEMENTS'
  | 'REPAS'
  | 'LOGICIELS'
  | 'HONORAIRES'
  | 'BANQUE'
  | 'ENTRETIEN'
  | 'ASSURANCES'
  | 'AUTRES_DEPENSES'
  | 'PRESTATIONS'
  | 'MARCHANDISES'
  | 'AUTRES_VENTES';

export type EntryKind = 'purchase' | 'sale';

export interface OwnerCategory {
  code: OwnerCategoryCode;
  label: string;
  kind: EntryKind;
  /** Chart account code; null means the default account of the kind. */
  accountCode: string | null;
}

export const OWNER_CATEGORIES: readonly OwnerCategory[] = [
  { code: 'FOURNITURES', label: 'Fournitures', kind: 'purchase', accountCode: '606' },
  { code: 'TELECOM', label: 'Téléphone et internet', kind: 'purchase', accountCode: '626' },
  { code: 'LOYER', label: 'Loyer et locations', kind: 'purchase', accountCode: '613' },
  { code: 'DEPLACEMENTS', label: 'Déplacements', kind: 'purchase', accountCode: '6251' },
  { code: 'REPAS', label: 'Repas et réceptions', kind: 'purchase', accountCode: '6257' },
  { code: 'LOGICIELS', label: 'Logiciels et services', kind: 'purchase', accountCode: '604' },
  { code: 'HONORAIRES', label: 'Honoraires', kind: 'purchase', accountCode: '622' },
  { code: 'BANQUE', label: 'Frais bancaires', kind: 'purchase', accountCode: '6278' },
  { code: 'ENTRETIEN', label: 'Entretien et réparations', kind: 'purchase', accountCode: '615' },
  { code: 'ASSURANCES', label: 'Assurances', kind: 'purchase', accountCode: '616' },
  { code: 'AUTRES_DEPENSES', label: 'Autres dépenses', kind: 'purchase', accountCode: null },
  { code: 'PRESTATIONS', label: 'Prestations de services', kind: 'sale', accountCode: '705' },
  { code: 'MARCHANDISES', label: 'Ventes de marchandises', kind: 'sale', accountCode: '707' },
  { code: 'AUTRES_VENTES', label: 'Autres ventes', kind: 'sale', accountCode: null },
];

export interface CategoryAccount {
  id: string;
  code: string;
  archivedAt?: string | null;
}

export interface CategoryContext {
  accounts: readonly CategoryAccount[];
  /** System account ids by role; only the two defaults are used here. */
  system: { DEFAULT_EXPENSE?: string; DEFAULT_REVENUE?: string };
}

const defaultOf = (kind: EntryKind, ctx: CategoryContext) =>
  (kind === 'sale' ? ctx.system.DEFAULT_REVENUE : ctx.system.DEFAULT_EXPENSE) ?? null;

export const ownerCategory = (code: OwnerCategoryCode) =>
  OWNER_CATEGORIES.find((c) => c.code === code)!;

/** The account a category books to in this company's chart. */
export function resolveCategory(
  code: OwnerCategoryCode,
  ctx: CategoryContext,
): { accountId: string | null; fallback: boolean } {
  const cat = ownerCategory(code);
  if (cat.accountCode) {
    const account = ctx.accounts.find((a) => a.code === cat.accountCode && !a.archivedAt);
    if (account) return { accountId: account.id, fallback: false };
  }
  return { accountId: defaultOf(cat.kind, ctx), fallback: cat.accountCode !== null };
}

/** The first category booking to this account, or null for an account outside the list. */
export function categoryOfAccount(
  accountId: string,
  kind: EntryKind,
  ctx: CategoryContext,
): OwnerCategoryCode | null {
  for (const cat of OWNER_CATEGORIES) {
    if (cat.kind !== kind) continue;
    if (resolveCategory(cat.code, ctx).accountId === accountId) return cat.code;
  }
  return null;
}
