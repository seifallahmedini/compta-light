import { useState } from 'react';
import {
  categoryOfAccount,
  OWNER_CATEGORIES,
  resolveCategory,
  type Account,
  type CategoryContext,
  type EntryKind,
  type OwnerCategoryCode,
} from '@compta/domain';
import { AccountPicker } from '../../components/AccountPicker';
import { fr } from '../../i18n/fr';

const t = fr.owner.documents.form;
const OTHER = '__other';

/** The chart and default accounts in the shape the category helpers use. */
export function categoryContext(
  accounts: Account[],
  system: { role: string; accountId: string }[],
): CategoryContext {
  const role = (r: string) => system.find((s) => s.role === r)?.accountId;
  return {
    accounts: accounts.map((a) => ({
      id: a.id,
      code: a.code,
      archivedAt: a.isArchived ? 'archived' : null,
    })),
    system: { DEFAULT_EXPENSE: role('DEFAULT_EXPENSE'), DEFAULT_REVENUE: role('DEFAULT_REVENUE') },
  };
}

/** The category's name for an account, or the account itself when outside the list. */
export function categoryLabel(
  accountId: string | null,
  kind: EntryKind,
  ctx: CategoryContext,
  accounts: Account[],
): string {
  if (!accountId) return '';
  const code = categoryOfAccount(accountId, kind, ctx);
  if (code) return OWNER_CATEGORIES.find((c) => c.code === code)!.label;
  const a = accounts.find((x) => x.id === accountId);
  return a ? `${a.code} ${a.label}` : '';
}

/**
 * What an expense or a sale was for, in plain words. "Autre compte…" opens the accountant's
 * account picker for anything outside the list.
 */
export function CategoryPicker({
  id,
  kind,
  accountId,
  onChange,
  accounts,
  ctx,
  invalid,
}: {
  id: string;
  kind: EntryKind;
  accountId: string | null;
  onChange: (accountId: string | null) => void;
  accounts: Account[];
  ctx: CategoryContext;
  invalid?: boolean;
}) {
  const current = accountId ? categoryOfAccount(accountId, kind, ctx) : null;
  const [other, setOther] = useState(Boolean(accountId) && current === null);
  const options = OWNER_CATEGORIES.filter((c) => c.kind === kind);
  const classAccounts = accounts.filter((a) => a.code.startsWith(kind === 'sale' ? '7' : '6'));
  return (
    <div className="field">
      <label htmlFor={id}>{t.account}</label>
      <select
        id={id}
        className="select"
        value={other ? OTHER : (current ?? '')}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          if (e.target.value === OTHER) {
            setOther(true);
            return;
          }
          setOther(false);
          onChange(resolveCategory(e.target.value as OwnerCategoryCode, ctx).accountId);
        }}
      >
        {!current && !other && <option value="">{t.categoryPlaceholder}</option>}
        {options.map((c) => (
          <option key={c.code} value={c.code}>
            {c.label}
          </option>
        ))}
        <option value={OTHER}>{t.otherAccount}</option>
      </select>
      {other && (
        <AccountPicker
          label={t.otherAccountLabel}
          accounts={classAccounts}
          value={accountId}
          onChange={onChange}
          invalid={invalid}
        />
      )}
    </div>
  );
}
