import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { findPeriod, type Entry } from '@compta/domain';
import { ApiError } from '../../api/client';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount, formatDate, todayIso } from '../../lib/format';
import { fetchFiscalYears, fiscalYearsQueryKey } from '../fiscal/queries';
import { errorMessages } from './EntryForm';
import { SourceNote } from './SourceNote';
import { entriesQueryKey, reverseEntry } from './queries';

function ReverseDialog({ entry, onClose }: { entry: Entry; onClose: () => void }) {
  const t = fr.entries;
  const titleId = useId();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const years = useQuery({ queryKey: fiscalYearsQueryKey, queryFn: fetchFiscalYears });
  const today = todayIso();
  const todayOpen =
    findPeriod(
      (years.data ?? []).flatMap((y) => y.periods),
      today,
    )?.status === 'open';
  const [date, setDate] = useState(todayOpen ? today : entry.date);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const reverse = useMutation({
    mutationFn: () => reverseEntry(entry.id, date),
    onSuccess: async (rev) => {
      await queryClient.invalidateQueries({ queryKey: entriesQueryKey });
      toast(t.reversedDone(rev.number!));
      navigate(`/ecritures/${rev.id}`);
    },
    onError: (e) => {
      const details =
        e instanceof ApiError ? (e.problem.details as { errors?: never[] } | undefined) : undefined;
      setError(details?.errors ? errorMessages(details.errors).join(' ') : e.message);
    },
  });

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <div>
            <h2 id={titleId}>{t.reverseTitle}</h2>
            <p className="modal-sub">{t.reverseText(entry.number!)}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t.cancel}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <form
          className="form"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            reverse.mutate();
          }}
        >
          {error && <Alert>{error}</Alert>}
          <Field
            label={t.reverseDate}
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            autoFocus
          />
          <div className="modal-actions">
            <button type="button" className="button-secondary" onClick={onClose}>
              {t.cancel}
            </button>
            <button type="submit" className="button-primary" disabled={reverse.isPending}>
              {reverse.isPending && <span className="spinner" aria-hidden="true" />}
              {t.reverseConfirm}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** A posted entry: read-only, with its totals on a double rule and an "Extourner" action. */
export function PostedEntry({ entry }: { entry: Entry }) {
  const t = fr.entries;
  const [reversing, setReversing] = useState(false);
  const open = !entry.reversedById && !entry.reversesEntryId;
  // Bank bookings are undone from the bank screen, which also reopens the operation.
  const fromBank = entry.sourceType === 'bank';
  const canReverse = open && !fromBank;

  return (
    <div className="page">
      <header className="page-head page-head-actions">
        <div>
          <Link to="/ecritures" className="back-link">
            {t.back}
          </Link>
          <h1 className="page-title num">{entry.number}</h1>
          <p className="page-sub">
            {entry.journal.code} {entry.journal.label}, {formatDate(entry.date)}
          </p>
        </div>
        {open && fromBank && (
          <div className="head-actions">
            <Link className="button-secondary" to="/banque">
              <Icon name="bank" size={16} />
              {t.undoInBank}
            </Link>
          </div>
        )}
        {canReverse && (
          <div className="head-actions">
            <button type="button" className="button-secondary" onClick={() => setReversing(true)}>
              <Icon name="restore" size={16} />
              {t.reverse}
            </button>
          </div>
        )}
      </header>

      <div className="entry-status">
        <span className="tag tag-success">{t.posted}</span>
        {entry.postedAt && (
          <span className="meta">{t.postedOn(formatDate(entry.postedAt.slice(0, 10)))}</span>
        )}
        {entry.reversedById && (
          <Link to={`/ecritures/${entry.reversedById}`} className="tag tag-warn">
            {t.reversedBy(entry.reversedByNumber!)}
          </Link>
        )}
        {entry.reversesEntryId && (
          <Link to={`/ecritures/${entry.reversesEntryId}`} className="tag">
            {t.reverses(entry.reversesNumber!)}
          </Link>
        )}
      </div>

      <SourceNote entry={entry} />

      <section className="card table-card">
        <div className="entry-view-label">{entry.label}</div>
        <table className="data-table lines-table read-only">
          <thead>
            <tr>
              <th scope="col">{t.colAccount}</th>
              <th scope="col">{t.colLineLabel}</th>
              <th scope="col" className="amount">
                {t.colDebit}
              </th>
              <th scope="col" className="amount">
                {t.colCredit}
              </th>
            </tr>
          </thead>
          <tbody>
            {entry.lines.map((l) => (
              <tr key={l.id}>
                <td>
                  <span className="num line-code">{l.accountCode}</span> {l.accountLabel}
                </td>
                <td>
                  {l.label}
                  {l.taxCode && (
                    <span className="tag tag-quiet line-tax" title={t.taxCodeTitle}>
                      {l.taxCode}
                    </span>
                  )}
                </td>
                <td className="amount num">{formatAmount(l.debit)}</td>
                <td className="amount num">{formatAmount(l.credit)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={2} className="balanced-label">
                <Icon name="check" size={16} />
                {t.balanced}
              </td>
              <td className="amount num total-cell final">{formatAmount(entry.totalDebit)}</td>
              <td className="amount num total-cell final">{formatAmount(entry.totalCredit)}</td>
            </tr>
          </tfoot>
        </table>
      </section>

      {reversing && <ReverseDialog entry={entry} onClose={() => setReversing(false)} />}
    </div>
  );
}
