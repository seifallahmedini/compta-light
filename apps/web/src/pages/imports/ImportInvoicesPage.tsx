import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import {
  invoiceViewFromTeif,
  buildQuickEntry,
  formatMf,
  type Entry,
  type SystemAccountRole,
  type TaxRate,
} from '@compta/domain';
import { api, ApiError } from '../../api/client';
import { AccountPicker } from '../../components/AccountPicker';
import { Icon } from '../../components/Icon';
import { InvoiceDialog } from '../../components/invoice/InvoiceDialog';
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
      supplier: string;
    };

type Confirm = (post: boolean) => Promise<void>;

let nextKey = 1;
const fetchRates = () => api<TaxRate[]>('/tax-rates');

/** Drop El Fatoora files, check each invoice, then book it (one by one or all at once). */
export function ImportInvoicesPage() {
  const t = fr.imports;
  const [items, setItems] = useState<Item[]>([]);
  const [dragging, setDragging] = useState(false);
  const [bulk, setBulk] = useState(false);
  const confirms = useRef(new Map<number, Confirm>());
  const queryClient = useQueryClient();
  const history = useQuery({ queryKey: importsQueryKey, queryFn: fetchImports });

  const set = (key: number, item: Item) =>
    setItems((all) => all.map((i) => (i.key === key ? item : i)));
  const add = (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const key = nextKey++;
      setItems((all) => [...all, { key, file, state: 'reading' }]);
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

  const ready = items.filter((i): i is Extract<Item, { state: 'ready' }> => i.state === 'ready');
  const companyMfUnchecked = ready.some((i) => i.preview.review.includes('COMPANY_MF_UNCHECKED'));
  const register = useCallback((key: number, fn: Confirm | null) => {
    if (fn) confirms.current.set(key, fn);
    else confirms.current.delete(key);
  }, []);
  const confirmAll = async (post: boolean) => {
    setBulk(true);
    // One after the other: entry numbers follow the order of the list.
    for (const item of ready)
      await confirms.current
        .get(item.key)?.(post)
        .catch(() => undefined);
    setBulk(false);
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
          <Icon name="download" size={20} />
        </span>
        <span className="dropzone-text">
          <span className="dropzone-title">{dragging ? t.dropActive : t.drop}</span>
          <span className="dropzone-hint">{t.dropHint}</span>
        </span>
        <span className="button-secondary dropzone-button" aria-hidden="true">
          {t.browse}
        </span>
      </label>

      {companyMfUnchecked && (
        <p className="notice" role="note">
          <Icon name="alert" size={16} />
          {t.companyMf}
        </p>
      )}

      {ready.length > 1 && (
        <div className="bulk-bar" role="region" aria-label={t.ready(ready.length)}>
          <span className="bulk-count">{t.ready(ready.length)}</span>
          <button
            type="button"
            className="button-secondary"
            disabled={bulk}
            onClick={() => void confirmAll(false)}
          >
            {t.allDrafts}
          </button>
          <button
            type="button"
            className="button-primary"
            disabled={bulk}
            onClick={() => void confirmAll(true)}
          >
            {bulk && <span className="spinner" aria-hidden="true" />}
            {t.allPost}
          </button>
        </div>
      )}

      <div className="import-list">
        {items.map((item) => (
          <ImportCard
            key={item.key}
            item={item}
            register={register}
            onDone={(entry, label, supplier) =>
              set(item.key, {
                key: item.key,
                file: item.file,
                state: 'done',
                entryId: entry.id,
                number: entry.number,
                label,
                supplier,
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

interface CardProps {
  item: Item;
  register: (key: number, fn: Confirm | null) => void;
  onDone: (entry: Entry, label: string, supplier: string) => void;
  onDiscard: () => void;
}

function ImportCard({ item, register, onDone, onDiscard }: CardProps) {
  const t = fr.imports;
  if (item.state === 'reading') {
    return (
      <article className="card import-row" aria-busy="true">
        <span className="spinner" aria-hidden="true" />
        <span className="import-row-main">{item.file.name}</span>
        <span className="muted">{t.reading}</span>
      </article>
    );
  }
  if (item.state === 'failed') {
    return (
      <article className="card import-row import-failed" aria-label={item.file.name}>
        <Icon name="alert" size={18} />
        <p className="import-row-main" role="alert">
          <strong>{item.file.name}</strong>
          <span>
            {t.failed} : {item.error}
          </span>
        </p>
        <button
          type="button"
          className="icon-button"
          aria-label={`${t.discard} ${item.file.name}`}
          onClick={onDiscard}
        >
          <Icon name="x" size={16} />
        </button>
      </article>
    );
  }
  if (item.state === 'done') {
    return (
      <article className="card import-row import-done" aria-label={item.label}>
        <Icon name="check" size={18} />
        <p className="import-row-main import-ok">
          <strong>{item.supplier}</strong>
          <span>{item.number ? t.donePosted(item.number) : t.doneDraft}</span>
        </p>
        <Link to={`/ecritures/${item.entryId}`} className="link-button">
          {t.open}
        </Link>
      </article>
    );
  }
  return (
    <ReadyCard
      itemKey={item.key}
      preview={item.preview}
      fileName={item.file.name}
      register={register}
      onDone={onDone}
      onDiscard={onDiscard}
    />
  );
}

function ReadyCard({
  itemKey,
  preview,
  fileName,
  register,
  onDone,
  onDiscard,
}: {
  itemKey: number;
  preview: TeifPreview;
  fileName: string;
  register: CardProps['register'];
  onDone: CardProps['onDone'];
  onDiscard: () => void;
}) {
  const t = fr.imports;
  const toast = useToast();
  const queryClient = useQueryClient();
  const { invoice, supplier } = preview;
  const [showInvoice, setShowInvoice] = useState(false);
  const label = `${supplier.name}, ${invoice.number}`;
  const proposed = preview.input.lines[0]?.accountId ?? null;
  const [accountId, setAccountId] = useState<string | null>(proposed);
  const [remember, setRemember] = useState(!supplier.hasDefaultAccount);
  const [showEntry, setShowEntry] = useState(false);
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const system = useQuery({ queryKey: systemAccountsQueryKey, queryFn: fetchSystemAccounts });
  const rates = useQuery({ queryKey: ['tax-rates'], queryFn: fetchRates, staleTime: Infinity });
  const byId = useMemo(() => new Map((accounts.data ?? []).map((a) => [a.id, a])), [accounts.data]);
  const tva = invoice.taxes.reduce((s, x) => s + Number(x.amount), 0).toFixed(3);
  const others = invoice.otherTaxes ?? [];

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
      onDone(entry, label, supplier.name);
    },
  });
  const discard = useMutation({
    mutationFn: () => discardImport(preview.importId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: importsQueryKey });
      onDiscard();
    },
  });

  // Lets "Tout comptabiliser" run this card's confirmation with its current choices.
  const { mutateAsync } = confirm;
  useEffect(() => {
    register(itemKey, accountId ? async (post) => void (await mutateAsync(post)) : null);
    return () => register(itemKey, null);
  }, [register, itemKey, accountId, mutateAsync]);

  const expenseAccounts = (accounts.data ?? []).filter(
    (a) => a.code.startsWith('6') || a.code.startsWith('2'),
  );
  const notes = preview.review.filter(
    (r) => r in t.review && (r !== 'DEFAULT_ACCOUNT' || accountId === proposed),
  );
  const busy = confirm.isPending || discard.isPending;

  return (
    <article className="card import-card" aria-label={label}>
      <header className="ic-head">
        <div className="ic-who">
          <h2 className="ic-supplier">
            {supplier.name}
            {supplier.id ? (
              <span className="tag tag-quiet">{t.knownSupplier}</span>
            ) : (
              <span className="tag tag-warn" title={t.newSupplierHint}>
                {t.newSupplier}
              </span>
            )}
          </h2>
          <dl className="ic-facts">
            <div>
              <dt>{t.invoiceNo}</dt>
              <dd className="num">
                {invoice.number} {t.dated} {formatDate(invoice.date)}
              </dd>
            </div>
            <div>
              <dt>{t.mf}</dt>
              <dd className="num">{formatMf(supplier.matriculeFiscal)}</dd>
            </div>
            <div>
              <dt>{t.file}</dt>
              <dd className="ic-file">{fileName}</dd>
            </div>
          </dl>
        </div>
        <div className="ic-total">
          <span className="ic-total-label">{t.ttc}</span>
          <span className="ic-total-amount num">{formatAmount(invoice.totalTtc)}</span>
          <button
            type="button"
            className="button-secondary button-small ic-view"
            onClick={() => setShowInvoice(true)}
          >
            <Icon name="receipt" size={16} />
            {fr.invoice.view}
          </button>
          <dl className="ic-breakdown">
            <div>
              <dt>{t.ht}</dt>
              <dd className="num">{formatAmount(invoice.totalHt)}</dd>
            </div>
            {others.map((o) => (
              <div key={o.name}>
                <dt>{o.name}</dt>
                <dd className="num">{formatAmount(o.amount)}</dd>
              </div>
            ))}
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
          </dl>
        </div>
      </header>

      {notes.length > 0 && (
        <ul className="ic-notes">
          {notes.map((n) => (
            <li key={n} data-tone={n === 'DEFAULT_ACCOUNT' ? 'warn' : undefined}>
              <Icon name={n === 'DEFAULT_ACCOUNT' ? 'alert' : 'check'} size={14} />
              {t.review[n]}
            </li>
          ))}
        </ul>
      )}

      <div className="ic-entry">
        <button
          type="button"
          className="disclosure"
          onClick={() => setShowEntry((v) => !v)}
          aria-expanded={showEntry}
        >
          <Icon name={showEntry ? 'chevronDown' : 'chevronRight'} size={14} />
          {showEntry ? t.hideEntry : t.showEntry}
        </button>
        {showEntry && built && (
          <table className="preview-table ic-table" aria-label={fr.quick.preview}>
            <thead>
              <tr>
                <th scope="col">{fr.entries.colAccount}</th>
                <th scope="col">{fr.entries.colLineLabel}</th>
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
                  <tr key={i} data-role={l.role}>
                    <td title={a ? `${a.code} ${a.label}` : undefined}>
                      <span className="num line-code">{a?.code}</span>
                      <span className="muted">{a?.label}</span>
                    </td>
                    <td>
                      {l.role === 'partner' ? '' : l.label}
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
      </div>

      {confirm.error && (
        <p className="import-error" role="alert">
          <Icon name="alert" size={16} />
          {confirm.error instanceof ApiError ? confirm.error.message : fr.errors.generic}
        </p>
      )}

      <footer className="ic-foot">
        <div className="ic-account">
          <span className="field-label" id={`acc-${itemKey}`}>
            {t.account}
          </span>
          <div className="report-picker">
            <AccountPicker
              accounts={expenseAccounts}
              value={accountId}
              onChange={setAccountId}
              label={`${t.account}, ${invoice.number}`}
            />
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
        <div className="ic-actions">
          <button
            type="button"
            className="button-danger-quiet"
            disabled={busy}
            onClick={() => discard.mutate()}
          >
            {t.discard}
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={busy || !accountId}
            onClick={() => confirm.mutate(false)}
            title={t.createDraftLong}
            aria-label={t.createDraftLong}
          >
            {t.createDraft}
          </button>
          <button
            type="button"
            className="button-primary"
            disabled={busy || !accountId}
            onClick={() => confirm.mutate(true)}
          >
            {confirm.isPending && <span className="spinner" aria-hidden="true" />}
            {confirm.isPending ? t.working : t.post}
          </button>
        </div>
      </footer>
      {showInvoice && (
        <InvoiceDialog
          view={invoiceViewFromTeif(invoice)}
          xmlHref={`/api/imports/${preview.importId}/file`}
          onClose={() => setShowInvoice(false)}
        />
      )}
    </article>
  );
}

function History({ rows }: { rows: ImportRow[] }) {
  const t = fr.imports;
  if (rows.length === 0) return <p className="muted">{t.historyEmpty}</p>;
  return (
    <div className="card table-card">
      <table className="data-table history-table">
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
              <td>
                <span className="row-title">{r.partnerName ?? ''}</span>
                {r.partnerMf && <span className="row-sub num">{formatMf(r.partnerMf)}</span>}
              </td>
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
                  <span className="tag tag-warn">{t.statusPending}</span>
                )}
              </td>
              <td>
                <a href={`/api/imports/${r.id}/file`} download className="file-link">
                  <Icon name="download" size={14} />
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
