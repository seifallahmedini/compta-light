import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Money } from '@compta/domain';
import { ApiError } from '../api/client';
import { AccountPicker } from '../components/AccountPicker';
import { Alert } from '../components/Alert';
import { Icon } from '../components/Icon';
import { Loading } from '../components/Loading';
import { MoneyInput } from '../components/MoneyInput';
import { useToast } from '../components/toast/Toasts';
import { fr } from '../i18n/fr';
import { formatAmount, formatDate } from '../lib/format';
import { accountsQueryKey, fetchAccounts } from './chart/queries';
import {
  createEntry,
  entriesQueryKey,
  fetchEntries,
  fetchJournals,
  journalsQueryKey,
  postEntryRequest,
} from './entries/queries';
import { fetchFiscalYears, fiscalYearsQueryKey } from './fiscal/queries';

const t = fr.firm.opening;
interface Line {
  key: number;
  accountId: string | null;
  debit: string | null;
  credit: string | null;
}
let nextKey = 0;
const blank = (): Line => ({ key: nextKey++, accountId: null, debit: null, credit: null });
const amount = (v: string | null) => (v ? Money.fromString(v) : Money.zero());

/**
 * The opening balances of a new client file: balance-sheet accounts (classes 1 to 5) entered
 * as one OD entry on the first day of the fiscal year, posted only when it balances.
 */
export function OpeningBalancesPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const journals = useQuery({ queryKey: journalsQueryKey, queryFn: fetchJournals });
  const years = useQuery({ queryKey: fiscalYearsQueryKey, queryFn: fetchFiscalYears });
  const existing = useQuery({
    queryKey: [...entriesQueryKey, 'opening'],
    queryFn: () => fetchEntries({ status: 'posted', q: t.entryLabel }),
  });
  const [lines, setLines] = useState<Line[]>(() => [blank(), blank()]);

  const balanceSheet = useMemo(
    () => (accounts.data ?? []).filter((a) => /^[1-5]/.test(a.code)),
    [accounts.data],
  );
  const firstYear = [...(years.data ?? [])].sort((a, b) => a.year - b.year)[0];
  const startDate = firstYear ? `${firstYear.year}-01-01` : null;
  const od = journals.data?.find((j) => j.code === 'OD');

  const totalDebit = Money.sum(lines.map((l) => amount(l.debit)));
  const totalCredit = Money.sum(lines.map((l) => amount(l.credit)));
  const difference = totalDebit.sub(totalCredit);
  const filled = lines.filter((l) => l.accountId && (l.debit || l.credit));
  const bothSides = lines.some((l) => l.debit && l.credit);
  const ready =
    filled.length >= 2 &&
    difference.isZero() &&
    !totalDebit.isZero() &&
    !bothSides &&
    od &&
    startDate;

  const save = useMutation({
    mutationFn: async () => {
      const entry = await createEntry({
        journalId: od!.id,
        date: startDate!,
        label: t.entryLabel,
        lines: filled.map((l) => ({ accountId: l.accountId!, debit: l.debit, credit: l.credit })),
      });
      return postEntryRequest(entry.id);
    },
    onSuccess: async (entry) => {
      await queryClient.invalidateQueries({ queryKey: entriesQueryKey });
      toast(t.saved);
      navigate(`/ecritures/${entry.id}`);
    },
  });

  const update = (key: number, patch: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const page = (body: React.ReactNode) => (
    <div className="page opening-page">
      <header className="page-head">
        <h1 className="page-title">{t.title}</h1>
        {startDate && <p className="page-sub">{t.sub(formatDate(startDate))}</p>}
      </header>
      {body}
    </div>
  );

  const queries = [accounts, journals, years, existing];
  const pending = queries.find((q) => q.isPending || q.isError);
  if (pending) return page(<Loading query={pending} />);
  const done = existing.data?.find((e) => e.label === t.entryLabel);
  if (done) {
    return page(
      <section className="card opening-done">
        <span className="todo-empty-mark" aria-hidden="true">
          <Icon name="check" size={18} />
        </span>
        <div>
          <h2>{t.doneTitle}</h2>
          <p className="card-sub">{t.doneText}</p>
          <Link className="button-secondary button-small" to={`/ecritures/${done.id}`}>
            {t.viewEntry(done.number ?? '')}
          </Link>
        </div>
      </section>,
    );
  }
  if (!startDate) {
    return page(
      <section className="card empty-state">
        <p>{t.noYear}</p>
        <Link className="button-primary" to="/exercices?ouvrir=1">
          {t.openYear}
        </Link>
      </section>,
    );
  }

  const serverError =
    save.error instanceof ApiError ? save.error.message : save.error ? fr.errors.generic : null;

  return page(
    <section className="card table-card opening-card">
      {serverError && <Alert>{serverError}</Alert>}
      <table className="data-table lines-table opening-table">
        <thead>
          <tr>
            <th scope="col">{t.colAccount}</th>
            <th scope="col" className="num">
              {t.colDebit}
            </th>
            <th scope="col" className="num">
              {t.colCredit}
            </th>
            <th scope="col">
              <span className="visually-hidden">{t.removeLine(0)}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.key} data-invalid={(l.debit && l.credit) || undefined}>
              <td>
                <AccountPicker
                  accounts={balanceSheet}
                  value={l.accountId}
                  onChange={(accountId) => update(l.key, { accountId })}
                  label={t.account(i + 1)}
                />
                {l.debit && l.credit && <span className="field-error">{t.bothSides}</span>}
              </td>
              <td className="num">
                <MoneyInput
                  className="money-input num"
                  aria-label={t.debit(i + 1)}
                  value={l.debit}
                  onChange={(debit) => update(l.key, { debit })}
                />
              </td>
              <td className="num">
                <MoneyInput
                  className="money-input num"
                  aria-label={t.credit(i + 1)}
                  value={l.credit}
                  onChange={(credit) => update(l.key, { credit })}
                />
              </td>
              <td className="row-actions">
                {lines.length > 2 && (
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={t.removeLine(i + 1)}
                    onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}
                  >
                    <Icon name="x" size={16} />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="opening-totals">
            <th scope="row">{t.totals}</th>
            <td className="num">{formatAmount(totalDebit.toString())}</td>
            <td className="num">{formatAmount(totalCredit.toString())}</td>
            <td />
          </tr>
        </tfoot>
      </table>
      <div className="opening-footer">
        <button
          type="button"
          className="button-secondary button-small"
          onClick={() => setLines((all) => [...all, blank()])}
        >
          <Icon name="plus" size={16} />
          {t.addLine}
        </button>
        <p
          className="opening-difference"
          data-balanced={difference.isZero() || undefined}
          aria-live="polite"
        >
          {difference.isZero() ? (
            <>
              <Icon name="check" size={16} />
              {t.balanced}
            </>
          ) : (
            <>
              <span>{t.difference}</span>
              <strong className="num" data-testid="difference">
                {formatAmount(difference.abs().toString())}
              </strong>
            </>
          )}
        </p>
        <button
          type="button"
          className="button-primary"
          disabled={!ready || save.isPending}
          onClick={() => save.mutate()}
        >
          {save.isPending && <span className="spinner" aria-hidden="true" />}
          {save.isPending ? t.saving : t.save}
        </button>
      </div>
    </section>,
  );
}
