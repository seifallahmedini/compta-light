import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Money,
  findPeriod,
  totals,
  validateEntry,
  type Entry,
  type EntryError,
  type EntryInput,
} from '@compta/domain';
import { ApiError } from '../../api/client';
import { AccountPicker } from '../../components/AccountPicker';
import { Icon } from '../../components/Icon';
import { MoneyInput } from '../../components/MoneyInput';
import { SourceNote } from './SourceNote';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount, todayIso } from '../../lib/format';
import { accountsQueryKey, fetchAccounts } from '../chart/queries';
import { fetchFiscalYears, fiscalYearsQueryKey } from '../fiscal/queries';
import {
  createEntry,
  deleteEntry,
  entriesQueryKey,
  fetchJournals,
  journalsQueryKey,
  postEntryRequest,
  updateEntry,
} from './queries';

interface LineState {
  key: number;
  accountId: string | null;
  debit: string | null;
  credit: string | null;
  label: string;
  /** Kept untouched from a quick entry or import: partner and TVA data of the line. */
  partnerId?: string | null;
  taxCode?: string | null;
  taxBase?: string | null;
}

let nextKey = 1;
const emptyLine = (debit: string | null = null, credit: string | null = null): LineState => ({
  key: nextKey++,
  accountId: null,
  debit,
  credit,
  label: '',
});

export function errorMessages(errors: EntryError[]): string[] {
  const t = fr.entries.errors;
  return errors.map((e) => {
    const line = 'line' in e ? e.line + 1 : 0;
    const account = 'account' in e ? e.account : '';
    const difference = 'difference' in e ? formatAmount(e.difference) : '';
    return (t[e.code] ?? (() => e.code))(line, account, difference);
  });
}

/** Create or edit a draft entry, and post it. */
export function EntryForm({ entry }: { entry?: Entry }) {
  const t = fr.entries;
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const journals = useQuery({ queryKey: journalsQueryKey, queryFn: fetchJournals });
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const fiscalYears = useQuery({ queryKey: fiscalYearsQueryKey, queryFn: fetchFiscalYears });

  const [journalId, setJournalId] = useState<string | null>(entry?.journal.id ?? null);
  const [date, setDate] = useState(entry?.date ?? todayIso());
  const [label, setLabel] = useState(entry?.label ?? '');
  const [lines, setLines] = useState<LineState[]>(
    entry
      ? entry.lines.map((l) => ({
          key: nextKey++,
          accountId: l.accountId,
          debit: l.debit,
          credit: l.credit,
          label: l.label ?? '',
          partnerId: l.partnerId,
          taxCode: l.taxCode,
          taxBase: l.taxBase,
        }))
      : [emptyLine(), emptyLine()],
  );
  const [errors, setErrors] = useState<string[]>([]);
  // Only a line the user just added takes the focus (not the lines of a draft being opened).
  const [focusKey, setFocusKey] = useState<number | null>(null);

  const effectiveJournalId = journalId ?? journals.data?.find((j) => j.code === 'OD')?.id ?? null;
  const sums = useMemo(
    () =>
      totals(
        lines.map((l) => ({
          debit: l.debit ? Money.fromString(l.debit) : null,
          credit: l.credit ? Money.fromString(l.credit) : null,
        })),
      ),
    [lines],
  );
  const filled = lines.filter((l) => l.accountId || l.debit || l.credit);
  const balanced = sums.difference.isZero() && !sums.debit.isZero();
  const canPost = balanced && filled.length >= 2;

  const input = (): EntryInput => ({
    journalId: effectiveJournalId!,
    date,
    label: label.trim(),
    lines: filled.map((l) => ({
      accountId: l.accountId ?? '',
      debit: l.debit,
      credit: l.credit,
      label: l.label.trim() || null,
      partnerId: l.partnerId ?? null,
      taxCode: l.taxCode ?? null,
      taxBase: l.taxBase ?? null,
    })),
  });

  const clientErrors = (): EntryError[] => {
    const allPeriods = (fiscalYears.data ?? []).flatMap((y) => y.periods);
    return validateEntry(
      {
        date,
        label,
        lines: filled.map((l) => ({
          accountId: l.accountId ?? '',
          debit: l.debit ? Money.fromString(l.debit) : null,
          credit: l.credit ? Money.fromString(l.credit) : null,
        })),
      },
      {
        account: (id) => {
          const a = accounts.data?.find((x) => x.id === id);
          return a && { code: a.code, isPostable: a.isPostable, isArchived: a.isArchived };
        },
        periodStatus: (d) => findPeriod(allPeriods, d)?.status ?? null,
      },
    );
  };

  const showError = (error: unknown) => {
    if (error instanceof ApiError) {
      const details = error.problem.details as { errors?: EntryError[] } | undefined;
      setErrors(details?.errors ? errorMessages(details.errors) : [error.message]);
    } else setErrors([fr.errors.generic]);
  };

  const save = useMutation({
    mutationFn: async (thenPost: boolean) => {
      const body = input();
      const saved = entry ? await updateEntry(entry.id, body) : await createEntry(body);
      return thenPost ? postEntryRequest(saved.id) : saved;
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: entriesQueryKey });
      setErrors([]);
      if (saved.status === 'posted') toast(t.postedDone(saved.number!));
      else toast(t.saved);
      navigate(`/ecritures/${saved.id}`, { replace: !entry });
    },
    onError: showError,
  });

  const remove = useMutation({
    mutationFn: () => deleteEntry(entry!.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: entriesQueryKey });
      toast(t.deleted);
      navigate('/ecritures');
    },
    onError: showError,
  });

  const saveDraft = () => {
    if (!filled.every((l) => !(l.debit && l.credit))) return;
    if (!label.trim()) return setErrors([t.errors.LABEL_REQUIRED!(0, '', '')]);
    save.mutate(false);
  };
  const post = () => {
    const errs = clientErrors();
    if (errs.length) return setErrors(errorMessages(errs));
    save.mutate(true);
  };

  const update = (key: number, patch: Partial<LineState>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  /** A new line takes the amount that balances the entry, on the side that does. */
  const addLine = () => {
    const diff = sums.difference;
    const line = diff.isZero()
      ? emptyLine()
      : diff.isPositive()
        ? emptyLine(null, diff.toString())
        : emptyLine(diff.neg().toString(), null);
    setLines((all) => [...all, line]);
    setFocusKey(line.key);
    return line;
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      saveDraft();
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      post();
    }
  };

  const busy = save.isPending || remove.isPending;
  const title = entry ? t.formTitleDraft : t.formTitleNew;

  return (
    <form
      className="page entry-form"
      onKeyDown={onKeyDown}
      onSubmit={(e: FormEvent) => (e.preventDefault(), post())}
      noValidate
    >
      <header className="page-head page-head-actions">
        <div>
          <Link to="/ecritures" className="back-link">
            {t.back}
          </Link>
          <h1 className="page-title">{title}</h1>
          <p className="page-sub shortcut-hint">
            <kbd>{t.shortcuts.save}</kbd> {t.shortcuts.saveText}, <kbd>{t.shortcuts.post}</kbd>{' '}
            {t.shortcuts.postText}
          </p>
        </div>
        <div className="head-actions">
          {entry && (
            <button
              type="button"
              className="button-danger-quiet"
              disabled={busy}
              onClick={() => window.confirm(t.deleteConfirm) && remove.mutate()}
            >
              {t.deleteDraft}
            </button>
          )}
          <button type="button" className="button-secondary" disabled={busy} onClick={saveDraft}>
            {save.isPending && !save.variables ? t.saving : t.saveDraft}
          </button>
          <button
            type="submit"
            className="button-primary"
            disabled={busy || !canPost}
            aria-describedby="entry-balance"
            title={canPost ? undefined : t.postBlocked}
          >
            {save.isPending && save.variables && <span className="spinner" aria-hidden="true" />}
            {save.isPending && save.variables ? t.posting : t.post}
          </button>
        </div>
      </header>

      {errors.length > 0 && (
        <div role="alert" className="alert alert-list">
          <Icon name="alert" size={18} />
          <div>
            <p>{t.cannotPost}</p>
            <ul>
              {errors.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {entry && <SourceNote entry={entry} />}

      <section className="card entry-head">
        <div className="field">
          <label htmlFor="entry-journal">{t.journal}</label>
          <select
            id="entry-journal"
            className="select"
            value={effectiveJournalId ?? ''}
            onChange={(e) => setJournalId(e.target.value)}
          >
            {journals.data?.map((j) => (
              <option key={j.id} value={j.id}>
                {j.code} {j.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="entry-date">{t.date}</label>
          <input
            id="entry-date"
            type="date"
            className="date-input"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="field entry-label">
          <label htmlFor="entry-label">{t.label}</label>
          <input
            id="entry-label"
            value={label}
            placeholder={t.labelPlaceholder}
            onChange={(e) => setLabel(e.target.value)}
            autoFocus={!entry}
          />
        </div>
      </section>

      <section className="card table-card entry-lines" aria-label={t.linesTitle}>
        <table className="data-table lines-table">
          <thead>
            <tr>
              <th scope="col" className="col-n">
                #
              </th>
              <th scope="col">{t.colAccount}</th>
              <th scope="col">{t.colLineLabel}</th>
              <th scope="col" className="amount">
                {t.colDebit}
              </th>
              <th scope="col" className="amount">
                {t.colCredit}
              </th>
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, i) => (
              <tr key={line.key}>
                <td className="col-n num">{i + 1}</td>
                <td className="col-account">
                  <AccountPicker
                    accounts={accounts.data ?? []}
                    value={line.accountId}
                    onChange={(accountId) => update(line.key, { accountId })}
                    label={`${t.colAccount}, ${t.lineN(i + 1)}`}
                    autoFocus={line.key === focusKey}
                  />
                </td>
                <td>
                  <div className="cell-with-tag">
                    <input
                      className="cell-input"
                      aria-label={`${t.colLineLabel}, ${t.lineN(i + 1)}`}
                      value={line.label}
                      onChange={(e) => update(line.key, { label: e.target.value })}
                    />
                    {line.taxCode && (
                      <span className="tag tag-quiet" title={t.taxCodeTitle}>
                        {line.taxCode}
                      </span>
                    )}
                  </div>
                </td>
                <td className="amount">
                  <MoneyInput
                    aria-label={`${t.colDebit}, ${t.lineN(i + 1)}`}
                    value={line.debit}
                    onChange={(debit) =>
                      update(line.key, { debit, ...(debit ? { credit: null } : {}) })
                    }
                  />
                </td>
                <td className="amount">
                  <MoneyInput
                    aria-label={`${t.colCredit}, ${t.lineN(i + 1)}`}
                    value={line.credit}
                    onChange={(credit) =>
                      update(line.key, { credit, ...(credit ? { debit: null } : {}) })
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && i === lines.length - 1) {
                        e.preventDefault();
                        addLine();
                      }
                    }}
                  />
                </td>
                <td className="row-actions">
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={t.removeLine(i + 1)}
                    disabled={lines.length <= 1}
                    onClick={() => setLines((all) => all.filter((l) => l.key !== line.key))}
                  >
                    <Icon name="x" size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td />
              <td colSpan={2}>
                <button type="button" className="link-button add-line" onClick={() => addLine()}>
                  <Icon name="plus" size={14} />
                  {t.addLine}
                </button>
              </td>
              <td className="amount num total-cell">{formatAmount(sums.debit.toString())}</td>
              <td className="amount num total-cell">{formatAmount(sums.credit.toString())}</td>
              <td />
            </tr>
          </tfoot>
        </table>
        <p
          id="entry-balance"
          className="balance"
          data-balanced={balanced || undefined}
          aria-live="polite"
        >
          <Icon name={balanced ? 'check' : 'alert'} size={16} />
          {balanced
            ? t.balanced
            : sums.difference.isZero()
              ? t.postBlocked
              : t.difference(formatAmount(sums.difference.abs().toString()))}
        </p>
      </section>
    </form>
  );
}
