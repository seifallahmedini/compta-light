import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  invoiceViewFromQuick,
  buildQuickEntry,
  QuickEntryError,
  STAMP_DUTY,
  type BuiltEntry,
  type Entry,
  type Partner,
  type QuickEntryInput,
  type SystemAccountRole,
  type TaxRate,
} from '@compta/domain';
import { api, ApiError } from '../../api/client';
import { AccountPicker } from '../../components/AccountPicker';
import { Icon } from '../../components/Icon';
import { InvoiceDocument } from '../../components/invoice/InvoiceDocument';
import { Modal } from '../../components/Modal';
import { MoneyInput } from '../../components/MoneyInput';
import { PartnerPicker } from '../../components/PartnerPicker';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount, todayIso } from '../../lib/format';
import {
  accountsQueryKey,
  fetchAccounts,
  fetchSystemAccounts,
  systemAccountsQueryKey,
} from '../chart/queries';
import { PartnerDialog } from '../partners/PartnerDialog';
import { fetchPartners, partnersQueryKey } from '../partners/queries';
import { entriesQueryKey, postEntryRequest } from './queries';

type Kind = 'sale' | 'purchase';
interface Line {
  key: number;
  accountId: string | null;
  label: string;
  ht: string | null;
  taxCode: string;
}
let nextKey = 1;

const fetchRates = () => api<TaxRate[]>('/tax-rates');

type SideView = 'invoice' | 'entry';
const SIDE_VIEW_KEY = 'compta-quick-side-view';
/** The last view chosen in this browser; the generated entry by default. */
function storedSideView(): SideView {
  try {
    return localStorage.getItem(SIDE_VIEW_KEY) === 'invoice' ? 'invoice' : 'entry';
  } catch {
    return 'entry';
  }
}

/** Sale or purchase invoice → balanced entry, previewed live with the same domain code as the server. */
export function QuickEntryPage() {
  const t = fr.quick;
  const ids = useId();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<Kind>(params.get('type') === 'achat' ? 'purchase' : 'sale');
  const [date, setDate] = useState(todayIso());
  const [reference, setReference] = useState('');
  const [partnerId, setPartnerId] = useState<string | null>(null);
  const [creatingPartner, setCreatingPartner] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [stamp, setStamp] = useState(true);
  const [rsCode, setRsCode] = useState('');
  const [printedTtc, setPrintedTtc] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sideView, setSideView] = useState<SideView>(storedSideView);
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const chooseSideView = (v: SideView) => {
    setSideView(v);
    try {
      localStorage.setItem(SIDE_VIEW_KEY, v);
    } catch {
      // Private mode: the choice simply isn't remembered.
    }
  };

  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const system = useQuery({ queryKey: systemAccountsQueryKey, queryFn: fetchSystemAccounts });
  const company = useQuery({
    queryKey: ['company'],
    queryFn: () => api<{ name: string; matriculeFiscal: string }>('/company'),
  });
  const rates = useQuery({ queryKey: ['tax-rates'], queryFn: fetchRates, staleTime: Infinity });
  const partners = useQuery({
    queryKey: [...partnersQueryKey, { kind: kind === 'sale' ? 'client' : 'supplier' }],
    queryFn: () => fetchPartners({ kind: kind === 'sale' ? 'client' : 'supplier' }),
  });
  const partner = partners.data?.find((p) => p.id === partnerId) ?? null;
  const roles = useMemo(
    () =>
      Object.fromEntries((system.data ?? []).map((s) => [s.role, s.accountId])) as Partial<
        Record<SystemAccountRole, string>
      >,
    [system.data],
  );
  const defaultAccount = roles[kind === 'sale' ? 'DEFAULT_REVENUE' : 'DEFAULT_EXPENSE'] ?? null;

  // One empty line on the default revenue or expense account to start with.
  useEffect(() => {
    if (defaultAccount && lines.length === 0) {
      setLines([
        { key: nextKey++, accountId: defaultAccount, label: '', ht: null, taxCode: 'TVA19' },
      ]);
    }
  }, [defaultAccount, lines.length]);

  const switchKind = (next: Kind) => {
    if (next === kind) return;
    setKind(next);
    setPartnerId(null);
    setRsCode('');
    setLines([]);
  };
  const pickPartner = (p: Partner | null) => {
    setPartnerId(p?.id ?? null);
    if (kind === 'purchase') setRsCode(p?.rsCode ?? '');
  };

  const tvaRates = (rates.data ?? []).filter((r) => r.kind === 'TVA' && r.validTo === null);
  const rsRates = (rates.data ?? []).filter((r) => r.kind === 'RS' && r.validTo === null);
  const codes = useMemo(
    () => new Map((accounts.data ?? []).map((a) => [a.id, a.code])),
    [accounts.data],
  );

  const input = (): QuickEntryInput => ({
    kind,
    date,
    reference: reference.trim(),
    partnerId,
    partnerName: partner?.name ?? null,
    lines: lines
      .filter((l) => l.ht || l.label.trim())
      .map((l) => ({
        accountId: l.accountId ?? '',
        label: l.label.trim() || null,
        ht: l.ht ?? '0',
        taxCode: l.taxCode,
      })),
    stamp: stamp ? STAMP_DUTY : null,
    rsCode: rsCode || null,
    totalTtc: printedTtc,
  });

  // Live preview: the same builder as the server.
  let built: BuiltEntry | null = null;
  let previewError: string | null = null;
  const ready = rates.data && system.data && lines.some((l) => l.ht);
  if (ready) {
    try {
      built = buildQuickEntry(input(), {
        rates: rates.data!,
        system: roles,
        accountCode: (id) => codes.get(id),
      });
    } catch (e) {
      previewError = e instanceof QuickEntryError ? (t.errors[e.code] ?? e.message) : String(e);
      if (e instanceof QuickEntryError && e.code === 'ROUNDING_TOO_LARGE') previewError = e.message;
    }
  }
  const accountOf = (id: string) => accounts.data?.find((a) => a.id === id);
  const invoice =
    built && company.data
      ? invoiceViewFromQuick(input(), built, rates.data!, {
          company: company.data,
          partner: partner
            ? {
                name: partner.name,
                matriculeFiscal: partner.matriculeFiscal,
                address: partner.address,
              }
            : null,
          accountLabel: (id) => accountOf(id)?.label ?? null,
        })
      : null;

  const save = useMutation({
    mutationFn: async (thenPost: boolean) => {
      const draft = await api<Entry>('/entries/quick', { method: 'POST', body: input() });
      return thenPost ? postEntryRequest(draft.id) : draft;
    },
    onSuccess: async (entry) => {
      await queryClient.invalidateQueries({ queryKey: entriesQueryKey });
      toast(entry.status === 'posted' ? t.posted(entry.number!) : t.saved);
      navigate(`/ecritures/${entry.id}`);
    },
    onError: (e) => setSubmitError(e instanceof ApiError ? e.message : fr.errors.generic),
  });

  const submit = (thenPost: boolean) => {
    setSubmitError(null);
    if (!reference.trim()) return setSubmitError(t.referenceRequired);
    if (lines.some((l) => l.ht && !l.accountId)) return setSubmitError(t.accountRequired);
    if (!built) return setSubmitError(previewError ?? t.previewEmpty);
    save.mutate(thenPost);
  };

  const update = (key: number, patch: Partial<Line>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const addLine = () =>
    setLines((all) => [
      ...all,
      {
        key: nextKey++,
        accountId: defaultAccount,
        label: '',
        ht: null,
        taxCode: all.at(-1)?.taxCode ?? 'TVA19',
      },
    ]);

  const sale = kind === 'sale';
  return (
    <>
      <form
        className="page quick-entry"
        noValidate
        onSubmit={(e: FormEvent) => (e.preventDefault(), submit(true))}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
            e.preventDefault();
            submit(false);
          } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            submit(true);
          }
        }}
      >
        <header className="page-head page-head-actions">
          <div>
            <Link to="/ecritures" className="back-link">
              {fr.entries.back}
            </Link>
            <h1 className="page-title">{t.title}</h1>
            <p className="page-sub">{t.sub}</p>
          </div>
          <div className="head-actions">
            <button
              type="button"
              className="button-secondary"
              disabled={save.isPending}
              onClick={() => submit(false)}
            >
              {t.saveDraft}
            </button>
            <button type="submit" className="button-primary" disabled={save.isPending || !built}>
              {save.isPending && <span className="spinner" aria-hidden="true" />}
              {save.isPending ? t.saving : t.post}
            </button>
          </div>
        </header>

        {submitError && (
          <div role="alert" className="alert">
            <Icon name="alert" size={18} />
            <p>{submitError}</p>
          </div>
        )}

        <div className="quick-grid">
          <div className="quick-main">
            <section className="card quick-head">
              <fieldset className="field segmented-field quick-kind">
                <legend>{t.kindLabel}</legend>
                <div className="segmented segmented-2" role="radiogroup">
                  {(['sale', 'purchase'] as const).map((k) => (
                    <label key={k} className="segment">
                      <input
                        type="radio"
                        name={`${ids}-kind`}
                        checked={kind === k}
                        onChange={() => switchKind(k)}
                      />
                      <span>{k === 'sale' ? t.sale : t.purchase}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="field">
                <label htmlFor={`${ids}-partner`}>{sale ? t.customer : t.supplier}</label>
                <PartnerPicker
                  id={`${ids}-partner`}
                  label={sale ? t.customer : t.supplier}
                  partners={partners.data ?? []}
                  value={partnerId}
                  onChange={pickPartner}
                  onCreate={setCreatingPartner}
                />
              </div>
              <div className="field">
                <label htmlFor={`${ids}-ref`}>{t.reference}</label>
                <input
                  id={`${ids}-ref`}
                  className="num"
                  value={reference}
                  placeholder={t.referencePlaceholder}
                  onChange={(e) => setReference(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="field">
                <label htmlFor={`${ids}-date`}>{t.date}</label>
                <input
                  id={`${ids}-date`}
                  type="date"
                  className="date-input"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </div>
            </section>

            <section className="card table-card" aria-label={t.linesTitle}>
              <table className="data-table lines-table quick-lines">
                <thead>
                  <tr>
                    <th scope="col">{t.colAccount}</th>
                    <th scope="col">{t.colLabel}</th>
                    <th scope="col" className="amount">
                      {t.colHt}
                    </th>
                    <th scope="col">{t.colTax}</th>
                    <th scope="col">
                      <span className="visually-hidden">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={l.key}>
                      <td className="col-account">
                        <AccountPicker
                          accounts={accounts.data ?? []}
                          value={l.accountId}
                          onChange={(accountId) => update(l.key, { accountId })}
                          label={`${t.colAccount}, ${t.lineN(i + 1)}`}
                        />
                      </td>
                      <td>
                        <input
                          className="cell-input"
                          aria-label={`${t.colLabel}, ${t.lineN(i + 1)}`}
                          value={l.label}
                          onChange={(e) => update(l.key, { label: e.target.value })}
                        />
                      </td>
                      <td className="amount">
                        <MoneyInput
                          aria-label={`${t.colHt}, ${t.lineN(i + 1)}`}
                          value={l.ht}
                          onChange={(ht) => update(l.key, { ht })}
                        />
                      </td>
                      <td className="col-tax">
                        <select
                          className="cell-select"
                          aria-label={`${t.colTax}, ${t.lineN(i + 1)}`}
                          value={l.taxCode}
                          onChange={(e) => update(l.key, { taxCode: e.target.value })}
                        >
                          {tvaRates.map((r) => (
                            <option key={r.code} value={r.code}>
                              {r.code === 'EXO' ? 'Exonéré' : `${r.rateBp / 100} %`}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="row-actions">
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={t.removeLine(i + 1)}
                          disabled={lines.length <= 1}
                          onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}
                        >
                          <Icon name="x" size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={5}>
                      <button type="button" className="link-button add-line" onClick={addLine}>
                        <Icon name="plus" size={14} />
                        {t.addLine}
                      </button>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </section>

            <section className="card quick-options">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={stamp}
                  onChange={(e) => setStamp(e.target.checked)}
                />
                {t.stamp}
              </label>
              <div className="field">
                <label htmlFor={`${ids}-rs`}>{sale ? t.rsSale : t.rsPurchase}</label>
                <select
                  id={`${ids}-rs`}
                  className="select"
                  value={rsCode}
                  onChange={(e) => setRsCode(e.target.value)}
                >
                  <option value="">{t.rsNone}</option>
                  {rsRates.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.label}
                    </option>
                  ))}
                </select>
                {!sale && partner?.rsCode && partner.rsCode === rsCode && (
                  <p className="field-hint">{t.rsFromPartner}</p>
                )}
              </div>
              <div className="field">
                <label htmlFor={`${ids}-ttc`}>{t.printedTtc}</label>
                <MoneyInput
                  id={`${ids}-ttc`}
                  value={printedTtc}
                  onChange={setPrintedTtc}
                  className="money-input num field-like"
                />
                <p className="field-hint">{t.printedTtcHint}</p>
              </div>
            </section>
          </div>

          <aside className="quick-side" aria-live="polite">
            <section className="card quick-totals">
              <h2 className="side-title">{t.summary}</h2>
              <dl className="totals-list">
                <dt>{t.ht}</dt>
                <dd className="num">{formatAmount(built?.totals.ht ?? '0')}</dd>
                {built?.totals.taxes.map((tx) => (
                  <Fragment2 key={tx.code} label={tx.label} value={tx.amount} />
                ))}
                {built && built.totals.stamp !== '0.000' && (
                  <Fragment2 label={t.stampLine} value={built.totals.stamp} />
                )}
                {built && built.totals.rounding !== '0.000' && (
                  <Fragment2 label={t.rounding} value={built.totals.rounding} />
                )}
                <dt className="strong">{t.ttc}</dt>
                <dd className="num strong">{formatAmount(built?.totals.ttc ?? '0')}</dd>
                {built && built.totals.withholding !== '0.000' && (
                  <>
                    <Fragment2 label={t.withholding} value={`-${built.totals.withholding}`} />
                    <dt className="strong">{sale ? t.netSale : t.netPurchase}</dt>
                    <dd className="num strong final">{formatAmount(built.totals.net)}</dd>
                  </>
                )}
              </dl>
            </section>

            <section className="card quick-preview">
              <div className="quick-preview-head">
                <h2 className="side-title">{t.sidePreview}</h2>
                <div
                  className="segmented segmented-2 segmented-sm"
                  role="radiogroup"
                  aria-label={t.sideViewLabel}
                >
                  {(['invoice', 'entry'] as const).map((v) => (
                    <label key={v} className="segment">
                      <input
                        type="radio"
                        name={`${ids}-side`}
                        checked={sideView === v}
                        onChange={() => chooseSideView(v)}
                      />
                      <span>{v === 'invoice' ? t.sideInvoice : t.sideEntry}</span>
                    </label>
                  ))}
                </div>
              </div>
              {previewError ? (
                <p className="preview-error" role="alert">
                  <Icon name="alert" size={16} />
                  {previewError}
                </p>
              ) : !built ? (
                <p className="muted">{sideView === 'invoice' ? t.invoiceEmpty : t.previewEmpty}</p>
              ) : sideView === 'invoice' ? (
                invoice && (
                  <div className="quick-invoice">
                    <InvoiceDocument view={invoice} compact />
                    <button
                      type="button"
                      className="button-secondary button-small quick-invoice-expand"
                      onClick={() => setInvoiceOpen(true)}
                    >
                      <Icon name="expand" size={16} />
                      {t.expandInvoice}
                    </button>
                  </div>
                )
              ) : (
                <>
                  <p className="muted small">{t.previewHint(built.journalCode)}</p>
                  <table className="preview-table" aria-label={t.preview}>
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
                        const a = accountOf(l.accountId);
                        return (
                          <tr key={i} data-role={l.role}>
                            <td>
                              <span className="num line-code">{a?.code}</span>
                              <span className="preview-label">{l.label ?? a?.label}</span>
                              {l.taxCode && l.role !== 'amount' && (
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
                </>
              )}
            </section>
          </aside>
        </div>
      </form>
      {invoiceOpen && invoice && (
        <Modal
          title={t.invoiceDialogTitle}
          text={fr.invoice.controlHint}
          className="modal-invoice"
          onClose={() => setInvoiceOpen(false)}
        >
          <InvoiceDocument view={invoice} />
        </Modal>
      )}
      {/* Outside the invoice form: a nested form would submit the invoice. */}
      {creatingPartner !== null && (
        <PartnerDialog
          defaultKind={sale ? 'client' : 'supplier'}
          initialName={creatingPartner}
          onClose={() => setCreatingPartner(null)}
          onSaved={pickPartner}
        />
      )}
    </>
  );
}

function Fragment2({ label, value }: { label: string; value: string }) {
  const negative = value.startsWith('-');
  return (
    <>
      <dt>{label}</dt>
      <dd className="num">
        {negative ? `− ${formatAmount(value.slice(1))}` : formatAmount(value)}
      </dd>
    </>
  );
}
