import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loading } from '../../components/Loading';
import { useEffect, useId, useMemo, useState } from 'react';
import { Money, toTnd, type Entry, type SystemAccountRole } from '@compta/domain';
import { api, ApiError } from '../../api/client';
import { AccountPicker } from '../../components/AccountPicker';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount, formatCurrencyAmount, formatDate } from '../../lib/format';
import {
  accountsQueryKey,
  fetchAccounts,
  fetchSystemAccounts,
  systemAccountsQueryKey,
} from '../chart/queries';
import { normalize } from '../chart/queries';
import { entriesQueryKey } from '../entries/queries';
import {
  assignLine,
  bankAccountsQueryKey,
  fetchSuggestions,
  ignoreLine,
  matchLine,
  transferLine,
  type BankLineRow,
  type OpenItem,
} from './queries';

type Tab = 'invoice' | 'transfer' | 'other';
const FEES = /COMMISSION|FRAIS|AGIOS|TENUE DE COMPTE|COTISATION/i;

/** Books one bank operation: settle invoices, pair a transfer, or post it to another account. */
export function MatchPanel({ line, onClose }: { line: BankLineRow; onClose: () => void }) {
  const t = fr.matching;
  const ids = useId();
  const toast = useToast();
  const queryClient = useQueryClient();
  const data = useQuery({
    queryKey: ['bank-suggestions', line.id],
    queryFn: () => fetchSuggestions(line.id),
  });
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const system = useQuery({ queryKey: systemAccountsQueryKey, queryFn: fetchSystemAccounts });
  const role = (r: SystemAccountRole) => system.data?.find((s) => s.role === r)?.accountId ?? null;

  const s = data.data;
  const currency = s?.line.currency ?? 'TND';
  const foreign = currency !== 'TND';
  const incoming = !Money.fromString(line.amount).isNegative();
  const [tab, setTab] = useState<Tab>('invoice');
  const [rate, setRate] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [transferId, setTransferId] = useState<string | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [label, setLabel] = useState(line.label);
  const [vat, setVat] = useState('');

  // Sensible first choices once the suggestions arrive.
  useEffect(() => {
    if (!s) return;
    if (s.rateHint) setRate(s.rateHint);
    if (s.suggestions[0]?.reasons.includes('AMOUNT')) setSelected([s.suggestions[0].item.lineId]);
    if (s.suggestions.length === 0 && s.transfers.length > 0) setTab('transfer');
    else if (s.suggestions.length === 0 && !incoming && FEES.test(line.label)) setTab('other');
    if (s.transfers.length === 1) setTransferId(s.transfers[0]!.id);
  }, [s, incoming, line.label]);
  useEffect(() => {
    if (!accountId && !incoming && FEES.test(line.label)) {
      const fees = role('BANK_FEES');
      if (fees) {
        setAccountId(fees);
        setVat('TVA19');
      }
    }
  }, [system.data]);

  const validRate = !foreign || (Number(rate) > 0 && /^\d{1,4}(\.\d{1,6})?$/.test(rate));
  const tnd = foreign
    ? validRate
      ? toTnd(line.amount, rate)
      : null
    : Money.fromString(line.amount).abs().toString();
  const items = s?.openItems ?? [];
  const chosen = items.filter((i) => selected.includes(i.lineId));
  const chosenTotal = Money.sum(chosen.map((i) => Money.fromString(i.amount)));
  const diff = tnd && chosen.length ? Money.fromString(tnd).sub(chosenTotal) : null;
  const filtered = useMemo(() => {
    const q = normalize(search.trim());
    return q
      ? items.filter((i) =>
          normalize(`${i.entryNumber} ${i.partnerName ?? ''} ${i.label}`).includes(q),
        )
      : items;
  }, [items, search]);

  const done = async (entryId: string) => {
    const entry = await api<Entry>(`/entries/${entryId}`);
    await Promise.all(
      [['bank-lines'], bankAccountsQueryKey, entriesQueryKey, ['bank-suggestions']].map(
        (queryKey) => queryClient.invalidateQueries({ queryKey }),
      ),
    );
    toast(t.done(entry.number ?? ''));
    onClose();
  };
  const r = foreign ? rate : null;
  const match = useMutation({
    mutationFn: () => matchLine(line.id, { itemLineIds: selected, rate: r }),
    onSuccess: (x) => done(x.entryId),
  });
  const transfer = useMutation({
    mutationFn: () => transferLine(line.id, { otherLineId: transferId!, rate: r }),
    onSuccess: (x) => done(x.entryId),
  });
  const assign = useMutation({
    mutationFn: () =>
      assignLine(line.id, { accountId: accountId!, label, vatCode: vat || null, rate: r }),
    onSuccess: (x) => done(x.entryId),
  });
  const ignore = useMutation({
    mutationFn: () => ignoreLine(line.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['bank-lines'] });
      await queryClient.invalidateQueries({ queryKey: bankAccountsQueryKey });
      toast(t.ignored);
      onClose();
    },
  });
  const error = [match, transfer, assign, ignore].find((m) => m.error)?.error;
  const busy = [match, transfer, assign, ignore].some((m) => m.isPending);

  const toggle = (id: string) =>
    setSelected((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));
  const ItemRow = ({ item, reasons }: { item: OpenItem; reasons?: string[] }) => (
    <label className="match-item" data-selected={selected.includes(item.lineId) || undefined}>
      <input
        type="checkbox"
        checked={selected.includes(item.lineId)}
        onChange={() => toggle(item.lineId)}
      />
      <span className="match-item-main">
        <span className="match-item-title">
          {item.partnerName ?? item.label}
          <span className="num muted">{item.entryNumber}</span>
        </span>
        <span className="match-item-meta">
          {formatDate(item.date)}
          {reasons?.map((x) => (
            <span key={x} className="tag tag-quiet">
              {t.reasons[x]}
            </span>
          ))}
        </span>
      </span>
      <span className="num match-item-amount">{formatAmount(item.amount)}</span>
    </label>
  );

  return (
    <aside className="card match-panel" aria-labelledby={`${ids}-title`}>
      <header className="match-head">
        <div>
          <h2 id={`${ids}-title`} className="side-title">
            {t.title}
          </h2>
          <p className="match-line-label">{line.label}</p>
          <p className="match-line-meta">
            <span className="num">{formatDate(line.date)}</span>
            <span className={incoming ? 'match-in num' : 'match-out num'}>
              {incoming ? '+' : '−'}{' '}
              {formatCurrencyAmount(Money.fromString(line.amount).abs().toString(), currency)}{' '}
              {currency}
            </span>
          </p>
        </div>
        <button type="button" className="icon-button" aria-label={t.close} onClick={onClose}>
          <Icon name="x" size={18} />
        </button>
      </header>

      {foreign && (
        <div className="match-rate">
          <div className="field">
            <label htmlFor={`${ids}-rate`}>{t.rate(currency)}</label>
            <input
              id={`${ids}-rate`}
              className="field-like num"
              inputMode="decimal"
              value={rate}
              placeholder="3,1000"
              onChange={(e) => setRate(e.target.value.replace(',', '.').trim())}
              aria-invalid={rate !== '' && !validRate ? true : undefined}
            />
          </div>
          <p className="match-tnd">
            <span className="muted">{t.tndValue}</span>
            <strong className="num">{tnd ? `${formatAmount(tnd)} DT` : '—'}</strong>
          </p>
          {s?.rateHint && <p className="field-hint">{t.rateHint}</p>}
        </div>
      )}

      <div className="chips match-tabs" role="tablist" aria-label={t.title}>
        {(
          [
            ['invoice', t.tabInvoice],
            ['transfer', t.tabTransfer],
            ['other', t.tabOther],
          ] as const
        ).map(([value, text]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            aria-pressed={tab === value}
            onClick={() => setTab(value)}
          >
            {text}
          </button>
        ))}
      </div>

      {!s ? (
        <Loading query={data} />
      ) : tab === 'invoice' ? (
        <div className="match-body">
          <p className="match-section">{t.suggested}</p>
          {s.suggestions.length === 0 ? (
            <p className="muted small">{t.noSuggestion}</p>
          ) : (
            <div className="match-list">
              {s.suggestions.map((x) => (
                <ItemRow key={x.item.lineId} item={x.item} reasons={x.reasons} />
              ))}
            </div>
          )}
          <details className="match-all">
            <summary>{t.allOpen(items.length)}</summary>
            <input
              type="search"
              className="field-like"
              placeholder={t.searchOpen}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t.searchOpen}
            />
            <div className="match-list">
              {filtered.slice(0, 50).map((i) => (
                <ItemRow key={i.lineId} item={i} />
              ))}
            </div>
          </details>
          {chosen.length > 0 && (
            <dl className="match-summary">
              <dt>{t.selected}</dt>
              <dd className="num">{formatAmount(chosenTotal.toString())}</dd>
              {diff && !diff.isZero() && (
                <dd className={foreign ? 'match-fx' : 'match-mismatch'}>
                  {foreign
                    ? (incoming ? diff.isPositive() : diff.isNegative())
                      ? t.gain(formatAmount(diff.abs().toString()))
                      : t.loss(formatAmount(diff.abs().toString()))
                    : t.mismatch(formatAmount(diff.abs().toString()))}
                </dd>
              )}
            </dl>
          )}
          <button
            type="button"
            className="button-primary match-submit"
            disabled={
              busy || chosen.length === 0 || !tnd || (!foreign && Boolean(diff && !diff.isZero()))
            }
            onClick={() => match.mutate()}
          >
            {match.isPending ? t.working : t.matchButton}
          </button>
        </div>
      ) : tab === 'transfer' ? (
        <div className="match-body">
          <p className="muted small">{t.transferIntro}</p>
          {s.transfers.length === 0 ? (
            <p className="muted small">{t.noTransfer}</p>
          ) : (
            <div className="match-list" role="radiogroup">
              {s.transfers.map((x) => (
                <label
                  key={x.id}
                  className="match-item"
                  data-selected={transferId === x.id || undefined}
                >
                  <input
                    type="radio"
                    name={`${ids}-transfer`}
                    checked={transferId === x.id}
                    onChange={() => setTransferId(x.id)}
                  />
                  <span className="match-item-main">
                    <span className="match-item-title">{x.label}</span>
                    <span className="match-item-meta">
                      {x.accountName}, {formatDate(x.date)}
                    </span>
                  </span>
                  <span className="num match-item-amount">
                    {formatCurrencyAmount(Money.fromString(x.amount).abs().toString(), x.currency)}{' '}
                    {x.currency}
                  </span>
                </label>
              ))}
            </div>
          )}
          <button
            type="button"
            className="button-primary match-submit"
            disabled={busy || !transferId}
            onClick={() => transfer.mutate()}
          >
            {transfer.isPending ? t.working : t.transferButton}
          </button>
        </div>
      ) : (
        <div className="match-body">
          <div className="field">
            <span className="field-label">{t.account}</span>
            <div className="report-picker">
              <AccountPicker
                accounts={accounts.data ?? []}
                value={accountId}
                onChange={setAccountId}
                label={t.account}
                placeholder="6278, 58, 4…"
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor={`${ids}-label`}>{t.label}</label>
            <input
              id={`${ids}-label`}
              className="field-like"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={`${ids}-vat`}>{t.vat}</label>
            <select
              id={`${ids}-vat`}
              className="select"
              value={vat}
              onChange={(e) => setVat(e.target.value)}
            >
              <option value="">{t.vatNone}</option>
              <option value="TVA19">TVA 19 %</option>
              <option value="TVA13">TVA 13 %</option>
              <option value="TVA7">TVA 7 %</option>
            </select>
          </div>
          <button
            type="button"
            className="button-primary match-submit"
            disabled={busy || !accountId || !tnd}
            onClick={() => assign.mutate()}
          >
            {assign.isPending ? t.working : t.assignButton}
          </button>
        </div>
      )}

      {error && (
        <p className="import-error" role="alert">
          <Icon name="alert" size={16} />
          {error instanceof ApiError ? error.message : fr.errors.generic}
        </p>
      )}

      <footer className="match-foot">
        <button
          type="button"
          className="link-button"
          disabled={busy}
          onClick={() => ignore.mutate()}
        >
          {t.ignore}
        </button>
      </footer>
    </aside>
  );
}
