import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import {
  buildQuickEntry,
  formatMf,
  type Account,
  type Entry,
  type SystemAccountRole,
  type TaxRate,
} from '@compta/domain';
import { api, ApiError } from '../../api/client';
import { AccountPicker } from '../../components/AccountPicker';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount, formatDate } from '../../lib/format';
import {
  accountsQueryKey,
  fetchAccounts,
  fetchSystemAccounts,
  systemAccountsQueryKey,
} from '../chart/queries';
import { entriesQueryKey } from '../entries/queries';
import { partnersQueryKey } from '../partners/queries';
import {
  confirmImport,
  discardImport,
  fetchImports,
  importsQueryKey,
  uploadTeif,
  type ImportRow,
  type TeifPreview,
} from './queries';

type Item =
  | { key: number; file: File; state: 'reading' }
  | { key: number; file: File; state: 'failed'; error: string }
  | { key: number; file: File; state: 'ready'; preview: TeifPreview }
  | {
      key: number;
      file: File;
      state: 'done';
      entryId: string;
      number: string | null;
      label: string;
    };

let nextKey = 1;
const fetchRates = () => api<TaxRate[]>('/tax-rates');

/** Drop El Fatoora files, check each invoice, then create its entry. */
export function ImportInvoicesPage() {
  const t = fr.imports;
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const queryClient = useQueryClient();
  const history = useQuery({ queryKey: importsQueryKey, queryFn: fetchImports });

  const set = (key: number, item: Item) =>
    setItems((all) => all.map((i) => (i.key === key ? item : i)));
  const add = (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const key = nextKey++;
      setItems((all) => [{ key, file, state: 'reading' }, ...all]);
      uploadTeif(file)
        .then((preview) => set(key, { key, file, state: 'ready', preview }))
        .catch((e: unknown) =>
          set(key, {
            key,
            file,
            state: 'failed',
            error: e instanceof ApiError ? e.message : fr.errors.generic,
          }),
        )
        .finally(() => void queryClient.invalidateQueries({ queryKey: importsQueryKey }));
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) add(e.dataTransfer.files);
  };

  return (
    <div className="page">
      <header className="page-head">
        <Link to="/ecritures" className="back-link">
          {fr.entries.back}
        </Link>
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
          ref={input}
          type="file"
          accept=".xml,text/xml,application/xml"
          multiple
          className="visually-hidden"
          onChange={(e) => {
            if (e.target.files?.length) add(e.target.files);
            e.target.value = '';
          }}
        />
        <span className="dropzone-icon" aria-hidden="true">
          <Icon name="download" size={22} />
        </span>
        <span className="dropzone-title">
          {t.drop} {t.dropOr} <span className="dropzone-link">{t.browse}</span>
        </span>
        <span className="dropzone-hint">{t.dropHint}</span>
      </label>

      <div className="import-list">
        {items.map((item) => (
          <ImportCard
            key={item.key}
            item={item}
            onDone={(entry, label) =>
              set(item.key, {
                key: item.key,
                file: item.file,
                state: 'done',
                entryId: entry.id,
                number: entry.number,
                label,
              })
            }
            onDiscard={() => setItems((all) => all.filter((i) => i.key !== item.key))}
          />
        ))}
      </div>

      <section className="import-history" aria-labelledby="import-history">
        <h2 id="import-history" className="section-title">
          {t.historyTitle}
        </h2>
        <History rows={history.data ?? []} />
      </section>
    </div>
  );
}

function ImportCard({
  item,
  onDone,
  onDiscard,
}: {
  item: Item;
  onDone: (entry: Entry, label: string) => void;
  onDiscard: () => void;
}) {
  const t = fr.imports;
  if (item.state === 'reading') {
    return (
      <article className="card import-card" aria-busy="true">
        <p className="import-file">{item.file.name}</p>
        <p className="muted">{t.reading}</p>
      </article>
    );
  }
  if (item.state === 'failed') {
    return (
      <article className="card import-card import-failed">
        <div className="import-card-head">
          <p className="import-file">{item.file.name}</p>
          <button type="button" className="icon-button" aria-label={t.discard} onClick={onDiscard}>
            <Icon name="x" size={16} />
          </button>
        </div>
        <p className="import-error" role="alert">
          <Icon name="alert" size={16} />
          <span>
            <strong>{t.failed} : </strong>
            {item.error}
          </span>
        </p>
      </article>
    );
  }
  if (item.state === 'done') {
    return (
      <article className="card import-card import-done" aria-label={item.label}>
        <p className="import-file">{item.file.name}</p>
        <p className="import-ok">
          <Icon name="check" size={16} />
          {item.number ? t.donePosted(item.number) : t.doneDraft}
          <Link to={`/ecritures/${item.entryId}`}>{t.open}</Link>
        </p>
      </article>
    );
  }
  return (
    <ReadyCard
      preview={item.preview}
      fileName={item.file.name}
      onDone={onDone}
      onDiscard={onDiscard}
    />
  );
}

function ReadyCard({
  preview,
  fileName,
  onDone,
  onDiscard,
}: {
  preview: TeifPreview;
  fileName: string;
  onDone: (entry: Entry, label: string) => void;
  onDiscard: () => void;
}) {
  const t = fr.imports;
  const toast = useToast();
  const queryClient = useQueryClient();
  const { invoice, supplier } = preview;
  const proposed = preview.input.lines[0]?.accountId ?? null;
  const [accountId, setAccountId] = useState<string | null>(proposed);
  const [remember, setRemember] = useState(!supplier.hasDefaultAccount);
  const [showEntry, setShowEntry] = useState(false);
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const system = useQuery({ queryKey: systemAccountsQueryKey, queryFn: fetchSystemAccounts });
  const rates = useQuery({ queryKey: ['tax-rates'], queryFn: fetchRates, staleTime: Infinity });
  const byId = useMemo(() => new Map((accounts.data ?? []).map((a) => [a.id, a])), [accounts.data]);
  const tva = invoice.taxes.reduce((s, x) => s + Number(x.amount), 0).toFixed(3);

  const built = useMemo(() => {
    if (!rates.data || !system.data) return null;
    const roles = Object.fromEntries(system.data.map((s) => [s.role, s.accountId])) as Partial<
      Record<SystemAccountRole, string>
    >;
    try {
      return buildQuickEntry(
        {
          ...preview.input,
          lines: preview.input.lines.map((l) => ({ ...l, accountId: accountId ?? l.accountId })),
        },
        { rates: rates.data, system: roles, accountCode: (id) => byId.get(id)?.code },
      );
    } catch {
      return null;
    }
  }, [preview.input, accountId, rates.data, system.data, byId]);

  const confirm = useMutation({
    mutationFn: async (post: boolean) => {
      const { entryId } = await confirmImport(preview.importId, {
        accountId: accountId !== proposed || remember ? accountId : null,
        rememberAccount: remember && Boolean(accountId),
        post,
      });
      return api<Entry>(`/entries/${entryId}`);
    },
    onSuccess: async (entry) => {
      await Promise.all(
        [entriesQueryKey, importsQueryKey, partnersQueryKey].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
      toast(entry.number ? t.donePosted(entry.number) : t.doneDraft);
      onDone(entry, `${supplier.name}, ${invoice.number}`);
    },
  });
  const discard = useMutation({
    mutationFn: () => discardImport(preview.importId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: importsQueryKey });
      onDiscard();
    },
  });
  const expenseAccounts = (accounts.data ?? []).filter(
    (a: Account) => a.code.startsWith('6') || a.code.startsWith('2'),
  );
  const notes = preview.review.filter(
    (r) => r !== 'DEFAULT_ACCOUNT' || !accountId || accountId === proposed,
  );

  return (
    <article className="card import-card" aria-label={`${supplier.name}, ${invoice.number}`}>
      <div className="import-card-head">
        <div>
          <p className="import-file">{fileName}</p>
          <h2 className="import-supplier">{supplier.name}</h2>
          <p className="import-meta">
            <span className="num">{formatMf(supplier.matriculeFiscal)}</span>
            <span className={supplier.id ? 'tag tag-quiet' : 'tag tag-warn'}>
              {supplier.id ? t.knownSupplier : t.newSupplier}
            </span>
          </p>
          <p className="import-invoice">{t.invoice(invoice.number, formatDate(invoice.date))}</p>
        </div>
        <dl className="import-amounts">
          <div>
            <dt>{t.ht}</dt>
            <dd className="num">{formatAmount(invoice.totalHt)}</dd>
          </div>
          <div>
            <dt>{t.tva}</dt>
            <dd className="num">{formatAmount(tva)}</dd>
          </div>
          {invoice.stamp !== '0.000' && (
            <div>
              <dt>{t.stamp}</dt>
              <dd className="num">{formatAmount(invoice.stamp)}</dd>
            </div>
          )}
          <div className="strong">
            <dt>{t.ttc}</dt>
            <dd className="num">{formatAmount(invoice.totalTtc)}</dd>
          </div>
        </dl>
      </div>

      <div className="import-controls">
        <div className="field">
          <span className="field-label">{t.account}</span>
          <div className="report-picker">
            <AccountPicker
              accounts={expenseAccounts}
              value={accountId}
              onChange={setAccountId}
              label={`${t.account}, ${invoice.number}`}
            />
          </div>
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          {t.remember}
        </label>
      </div>

      {notes.length > 0 && (
        <ul className="import-notes">
          {notes.map((n) => (
            <li key={n}>
              <Icon name="alert" size={14} />
              {t.review[n] ?? n}
            </li>
          ))}
        </ul>
      )}

      {showEntry && built && (
        <table className="preview-table import-entry" aria-label={fr.quick.preview}>
          <thead>
            <tr>
              <th scope="col">{fr.entries.colAccount}</th>
              <th scope="col" className="amount">
                {fr.entries.colDebit}
              </th>
              <th scope="col" className="amount">
                {fr.entries.colCredit}
              </th>
            </tr>
          </thead>
          <tbody>
            {built.lines.map((l, i) => {
              const a = byId.get(l.accountId);
              return (
                <tr key={i}>
                  <td>
                    <span className="num line-code">{a?.code}</span>
                    <span className="preview-label">{l.label ?? a?.label}</span>
                    {l.taxCode && l.role === 'tax' && (
                      <span className="tag tag-quiet">{l.taxCode}</span>
                    )}
                  </td>
                  <td className="amount num">{formatAmount(l.debit)}</td>
                  <td className="amount num">{formatAmount(l.credit)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {confirm.error && (
        <p className="import-error" role="alert">
          <Icon name="alert" size={16} />
          {confirm.error instanceof ApiError ? confirm.error.message : fr.errors.generic}
        </p>
      )}

      <div className="import-actions">
        <button
          type="button"
          className="link-button"
          onClick={() => setShowEntry((v) => !v)}
          aria-expanded={showEntry}
        >
          {showEntry ? t.hideEntry : t.showEntry}
        </button>
        <span className="spacer" />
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
          className="button-secondary"
          disabled={confirm.isPending || !accountId}
          onClick={() => confirm.mutate(false)}
        >
          {t.createDraft}
        </button>
        <button
          type="button"
          className="button-primary"
          disabled={confirm.isPending || !accountId}
          onClick={() => confirm.mutate(true)}
        >
          {confirm.isPending && <span className="spinner" aria-hidden="true" />}
          {confirm.isPending ? t.working : t.post}
        </button>
      </div>
    </article>
  );
}

function History({ rows }: { rows: ImportRow[] }) {
  const t = fr.imports;
  if (rows.length === 0) return <p className="muted">{t.historyEmpty}</p>;
  return (
    <div className="card table-card">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">{t.colDate}</th>
            <th scope="col">{t.colSupplier}</th>
            <th scope="col">{t.colNumber}</th>
            <th scope="col">{t.colStatus}</th>
            <th scope="col">{t.colFile}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="num">{formatDate(r.createdAt.slice(0, 10))}</td>
              <td>{r.partnerName ?? (r.partnerMf ? formatMf(r.partnerMf) : '')}</td>
              <td className="num">{r.documentNumber}</td>
              <td>
                {r.entryId ? (
                  <Link
                    to={`/ecritures/${r.entryId}`}
                    className={r.entryStatus === 'posted' ? 'tag tag-success' : 'tag'}
                  >
                    {r.entryNumber ?? t.statusDraft}
                  </Link>
                ) : (
                  <span className="tag tag-quiet">{t.statusPending}</span>
                )}
              </td>
              <td>
                <a href={`/api/imports/${r.id}/file`} download className="link-button">
                  {r.originalName}
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
