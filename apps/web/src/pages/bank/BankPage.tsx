import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type DragEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Money, type Account } from '@compta/domain';
import { ApiError } from '../../api/client';
import { AccountPicker } from '../../components/AccountPicker';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount, formatCurrencyAmount, formatDate } from '../../lib/format';
import { MatchPanel } from './MatchPanel';
import { AddAccountDialog } from '../chart/AddAccountDialog';
import { accountsQueryKey, fetchAccounts } from '../chart/queries';
import {
  bankAccountsQueryKey,
  confirmStatement,
  discardStatement,
  fetchBankAccounts,
  fetchBankLines,
  unmatchLine,
  uploadStatement,
  type BankAccountRow,
  type BankPreview,
} from './queries';

type Pending =
  | { state: 'reading'; name: string }
  | { state: 'failed'; name: string; error: string }
  | { state: 'ready'; preview: BankPreview };

const sides = (amount: string) => {
  const m = Money.fromString(amount);
  return m.isNegative()
    ? { debit: m.abs().toString(), credit: null }
    : { debit: null, credit: m.toString() };
};
const balance = (amount: string, currency: string) => {
  const m = Money.fromString(amount);
  return `${formatCurrencyAmount(m.abs().toString(), currency)} ${currency}${m.isNegative() ? ' (débiteur)' : ''}`;
};

/** Bank accounts, their operations, and the import of monthly statements. */
export function BankPage() {
  const t = fr.bank;
  const [pending, setPending] = useState<Pending | null>(null);
  const [dragging, setDragging] = useState(false);
  const [params, setParams] = useSearchParams();
  const accounts = useQuery({ queryKey: bankAccountsQueryKey, queryFn: fetchBankAccounts });
  const list = accounts.data ?? [];
  const selectedId = params.get('compte') ?? list[0]?.id ?? null;
  const selected = list.find((a) => a.id === selectedId) ?? null;

  const read = (file: File) => {
    setPending({ state: 'reading', name: file.name });
    uploadStatement(file)
      .then((preview) => setPending({ state: 'ready', preview }))
      .catch((e: unknown) =>
        setPending({
          state: 'failed',
          name: file.name,
          error: e instanceof ApiError ? e.message : fr.errors.generic,
        }),
      );
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) read(file);
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">{t.title}</h1>
        <p className="page-sub">{t.sub}</p>
      </header>

      <label
        className="dropzone"
        data-dragging={dragging || undefined}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <input
          type="file"
          accept=".pdf,application/pdf"
          className="visually-hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) read(file);
            e.target.value = '';
          }}
        />
        <span className="dropzone-icon" aria-hidden="true">
          <Icon name="bank" size={20} />
        </span>
        <span className="dropzone-text">
          <span className="dropzone-title">{dragging ? t.dropActive : t.drop}</span>
          <span className="dropzone-hint">{t.dropHint}</span>
        </span>
        <span className="button-secondary dropzone-button" aria-hidden="true">
          {t.browse}
        </span>
      </label>

      {pending?.state === 'reading' && (
        <article className="card import-row" aria-busy="true">
          <span className="spinner" aria-hidden="true" />
          <span className="import-row-main">{pending.name}</span>
          <span className="muted">{t.reading}</span>
        </article>
      )}
      {pending?.state === 'failed' && (
        <article className="card import-row import-failed" aria-label={pending.name}>
          <Icon name="alert" size={18} />
          <p className="import-row-main" role="alert">
            <strong>{pending.name}</strong>
            <span>
              {t.failed} : {pending.error}
            </span>
          </p>
          <button
            type="button"
            className="icon-button"
            aria-label={t.discard}
            onClick={() => setPending(null)}
          >
            <Icon name="x" size={16} />
          </button>
        </article>
      )}
      {pending?.state === 'ready' && (
        <StatementPreview
          preview={pending.preview}
          onDone={(bankAccountId) => {
            setPending(null);
            setParams({ compte: bankAccountId }, { replace: true });
          }}
          onDiscard={() => setPending(null)}
        />
      )}

      <section className="bank-section" aria-labelledby="bank-accounts">
        <h2 id="bank-accounts" className="section-title">
          {t.accountsTitle}
        </h2>
        {accounts.isSuccess && list.length === 0 ? (
          <p className="muted">{t.noAccounts}</p>
        ) : (
          <div className="bank-accounts" role="list">
            {list.map((a) => (
              <BankAccountCard
                key={a.id}
                account={a}
                selected={a.id === selectedId}
                onSelect={() => setParams({ compte: a.id }, { replace: true })}
              />
            ))}
          </div>
        )}
      </section>

      {selected && <BankLines account={selected} />}
    </div>
  );
}

function BankAccountCard({
  account,
  selected,
  onSelect,
}: {
  account: BankAccountRow;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = fr.bank;
  return (
    <button
      type="button"
      role="listitem"
      className="card bank-account"
      aria-current={selected || undefined}
      onClick={onSelect}
    >
      <span className="bank-account-head">
        <span className="bank-account-name">{account.name}</span>
        <span className="tag tag-quiet">{account.currency}</span>
      </span>
      <span className="bank-account-meta num">
        {account.accountCode} {account.accountLabel}
      </span>
      {account.statementBalance && (
        <span className="bank-account-balance num">
          {balance(account.statementBalance, account.currency)}
        </span>
      )}
      {account.statementDate && (
        <span className="bank-account-meta">
          {t.lastStatement(formatDate(account.statementDate))}
        </span>
      )}
      <span className={account.unmatched ? 'bank-account-todo' : 'bank-account-ok'}>
        {t.toMatch(account.unmatched)}
      </span>
    </button>
  );
}

function StatementPreview({
  preview,
  onDone,
  onDiscard,
}: {
  preview: BankPreview;
  onDone: (bankAccountId: string) => void;
  onDiscard: () => void;
}) {
  const t = fr.bank;
  const toast = useToast();
  const queryClient = useQueryClient();
  const s = preview.statement;
  const isNew = !preview.bankAccount;
  const [accountId, setAccountId] = useState<string | null>(null);
  const [name, setName] = useState(preview.suggestedName);
  const [creatingUnder, setCreatingUnder] = useState<Account | null>(null);
  const ledgerAccounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const treasury = (ledgerAccounts.data ?? []).filter((a) => a.code.startsWith('5'));
  const banksParent = ledgerAccounts.data?.find((a) => a.code === '532');
  // Next free one-digit sub-account under 532 (5321 exists in the seeded chart → 5322).
  const nextBankCode = (() => {
    if (!banksParent) return undefined;
    const used = new Set((ledgerAccounts.data ?? []).map((a) => a.code));
    for (let d = 1; d <= 9; d++) if (!used.has(`532${d}`)) return `532${d}`;
    return undefined;
  })();
  const already = preview.lines.length - preview.newLines;

  const confirm = useMutation({
    mutationFn: () =>
      confirmStatement(preview.importId, {
        accountId: isNew ? accountId : null,
        name: isNew ? name : null,
      }),
    onSuccess: async (r) => {
      await queryClient.invalidateQueries({ queryKey: bankAccountsQueryKey });
      await queryClient.invalidateQueries({ queryKey: ['bank-lines'] });
      toast(t.done(r.added, r.skipped));
      onDone(r.bankAccountId);
    },
  });
  const discard = useMutation({
    mutationFn: () => discardStatement(preview.importId),
    onSuccess: onDiscard,
  });

  const notes: string[] = [];
  if (preview.review.includes('CURRENCY')) notes.push(t.review.CURRENCY(s.currency));
  if (preview.review.includes('ALREADY_IMPORTED')) notes.push(t.review.ALREADY_IMPORTED(already));
  if (preview.review.includes('GAP') && preview.previousClosing) {
    notes.push(
      t.review.GAP(
        balance(preview.previousClosing, s.currency),
        balance(s.openingBalance, s.currency),
      ),
    );
  }

  return (
    <article className="card import-card statement-card" aria-label={preview.fileName}>
      <header className="ic-head">
        <div className="ic-who">
          <h2 className="ic-supplier">
            {preview.bankAccount?.name ?? `${s.bank} ${s.currency}`}
            <span className={isNew ? 'tag tag-warn' : 'tag tag-quiet'}>
              {isNew ? t.newAccount : t.knownAccount}
            </span>
          </h2>
          <dl className="ic-facts">
            {s.periodFrom && s.periodTo && (
              <div>
                <dt>Relevé</dt>
                <dd>{t.period(formatDate(s.periodFrom), formatDate(s.periodTo))}</dd>
              </div>
            )}
            {s.iban && (
              <div>
                <dt>{t.iban}</dt>
                <dd className="num">{s.iban}</dd>
              </div>
            )}
            <div>
              <dt>{t.currency}</dt>
              <dd>{s.currency}</dd>
            </div>
          </dl>
        </div>
        <dl className="statement-balances">
          <div>
            <dt>{t.opening}</dt>
            <dd className="num">{balance(s.openingBalance, s.currency)}</dd>
          </div>
          <div className="strong">
            <dt>{t.closing}</dt>
            <dd className="num">{balance(s.closingBalance, s.currency)}</dd>
          </div>
        </dl>
      </header>

      {notes.length > 0 && (
        <ul className="ic-notes">
          {notes.map((n) => (
            <li key={n} data-tone="warn">
              <Icon name="alert" size={14} />
              {n}
            </li>
          ))}
        </ul>
      )}

      <table className="preview-table statement-table" aria-label={preview.fileName}>
        <thead>
          <tr>
            <th scope="col">{t.colDate}</th>
            <th scope="col">{t.colLabel}</th>
            <th scope="col">{t.colRef}</th>
            <th scope="col" className="amount">
              {t.colDebit}
            </th>
            <th scope="col" className="amount">
              {t.colCredit}
            </th>
          </tr>
        </thead>
        <tbody>
          {preview.lines.map((l, i) => {
            const { debit, credit } = sides(l.amount);
            return (
              <tr key={i} data-already={l.alreadyImported || undefined}>
                <td className="num nowrap">{formatDate(l.date)}</td>
                <td>
                  {l.label}
                  {l.alreadyImported && <span className="tag tag-quiet">{t.already}</span>}
                </td>
                <td className="num muted">{l.reference}</td>
                <td className="amount num">{formatCurrencyAmount(debit, s.currency)}</td>
                <td className="amount num">{formatCurrencyAmount(credit, s.currency)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {confirm.error && (
        <p className="import-error" role="alert">
          <Icon name="alert" size={16} />
          {confirm.error instanceof ApiError ? confirm.error.message : fr.errors.generic}
        </p>
      )}

      <footer className="ic-foot">
        {isNew ? (
          <div className="statement-setup">
            <div className="field">
              <label htmlFor="bank-name">{t.name}</label>
              <input
                id="bank-name"
                className="field-like"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="field">
              <span className="field-label">{t.ledger}</span>
              <div className="report-picker">
                <AccountPicker
                  accounts={treasury}
                  value={accountId}
                  onChange={setAccountId}
                  label={t.ledger}
                  placeholder="5321, 532…"
                />
              </div>
              <p className="field-hint">
                {t.ledgerHint}{' '}
                {banksParent && (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => setCreatingUnder(banksParent)}
                  >
                    {t.createLedger(banksParent.code)}
                  </button>
                )}
              </p>
            </div>
          </div>
        ) : (
          <span />
        )}
        <div className="ic-actions">
          <button
            type="button"
            className="button-danger-quiet"
            disabled={discard.isPending}
            onClick={() => discard.mutate()}
          >
            {t.discard}
          </button>
          <button
            type="button"
            className="button-primary"
            disabled={confirm.isPending || preview.newLines === 0 || (isNew && !accountId)}
            onClick={() => confirm.mutate()}
          >
            {confirm.isPending && <span className="spinner" aria-hidden="true" />}
            {confirm.isPending ? t.working : t.import(preview.newLines)}
          </button>
        </div>
      </footer>

      {creatingUnder && (
        <AddAccountDialog
          parent={creatingUnder}
          initialCode={nextBankCode}
          initialLabel={`${s.bank} ${s.currency}`}
          onClose={() => setCreatingUnder(null)}
          onCreated={(a) => {
            setAccountId(a.id);
            setCreatingUnder(null);
          }}
        />
      )}
    </article>
  );
}

function BankLines({ account }: { account: BankAccountRow }) {
  const t = fr.bank;
  const toast = useToast();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'todo' | 'all'>(account.unmatched ? 'todo' : 'all');
  const [openId, setOpenId] = useState<string | null>(null);
  const lines = useQuery({
    queryKey: ['bank-lines', account.id],
    queryFn: () => fetchBankLines(account.id),
  });
  const status = {
    unmatched: t.statusUnmatched,
    matched: t.statusMatched,
    ignored: t.statusIgnored,
  };
  const all = lines.data ?? [];
  const shown = filter === 'todo' ? all.filter((l) => l.status === 'unmatched') : all;
  const open = all.find((l) => l.id === openId) ?? null;
  const undo = useMutation({
    mutationFn: (id: string) => unmatchLine(id),
    onSuccess: async () => {
      await Promise.all(
        [['bank-lines'], bankAccountsQueryKey, ['entries']].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      toast(fr.matching.undone);
    },
  });

  return (
    <section className="bank-section" aria-labelledby="bank-lines">
      <div className="section-head">
        <h2 id="bank-lines" className="section-title">
          {t.linesTitle(account.name)}
        </h2>
        <div className="chips" role="group" aria-label={t.linesTitle(account.name)}>
          <button type="button" aria-pressed={filter === 'todo'} onClick={() => setFilter('todo')}>
            {t.filterTodo} ({account.unmatched})
          </button>
          <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
            {t.filterAll}
          </button>
        </div>
      </div>
      <div className={open ? 'match-layout' : undefined}>
        {lines.isSuccess && shown.length === 0 ? (
          <p className="muted">{filter === 'todo' && all.length ? t.allDone : t.noLines}</p>
        ) : (
          <div className="card table-card">
            <table className="data-table bank-lines-table">
              <thead>
                <tr>
                  <th scope="col">{t.colDate}</th>
                  <th scope="col">{t.colLabel}</th>
                  <th scope="col" className="amount">
                    {t.colDebit} ({account.currency})
                  </th>
                  <th scope="col" className="amount">
                    {t.colCredit} ({account.currency})
                  </th>
                  <th scope="col">Statut</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((l) => {
                  const { debit, credit } = sides(l.amount);
                  return (
                    <tr key={l.id} data-open={l.id === openId || undefined}>
                      <td className="num nowrap">{formatDate(l.date)}</td>
                      <td>
                        <span className="row-title">{l.label}</span>
                        {l.reference && <span className="row-sub num">{l.reference}</span>}
                      </td>
                      <td className="amount num">
                        {formatCurrencyAmount(debit, account.currency)}
                      </td>
                      <td className="amount num">
                        {formatCurrencyAmount(credit, account.currency)}
                      </td>
                      <td className="status-cell">
                        {l.status === 'unmatched' ? (
                          <button
                            type="button"
                            className="button-secondary button-small"
                            onClick={() => setOpenId(l.id)}
                          >
                            {t.open}
                          </button>
                        ) : l.status === 'matched' && l.entryId ? (
                          <span className="tags">
                            <Link
                              to={`/ecritures/${l.entryId}`}
                              className="tag tag-success"
                              title={fr.matching.matchedWith(l.entryNumber ?? '')}
                            >
                              {l.entryNumber}
                            </Link>
                            {l.rate && (
                              <span className="row-sub num">{formatAmount(l.amountTnd)} DT</span>
                            )}
                            <button
                              type="button"
                              className="link-button small"
                              disabled={undo.isPending}
                              onClick={() => undo.mutate(l.id)}
                            >
                              {fr.matching.undo}
                            </button>
                          </span>
                        ) : (
                          <span className="tags">
                            <span className="tag tag-quiet">{status[l.status]}</span>
                            <button
                              type="button"
                              className="link-button small"
                              disabled={undo.isPending}
                              onClick={() => undo.mutate(l.id)}
                            >
                              {fr.matching.restore}
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {open && <MatchPanel key={open.id} line={open} onClose={() => setOpenId(null)} />}
      </div>
    </section>
  );
}
