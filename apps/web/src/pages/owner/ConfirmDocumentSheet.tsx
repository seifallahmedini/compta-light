import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import {
  Money,
  type DocumentView,
  type MissingDocument,
  type QuickEntryInput,
  type SystemAccountRole,
} from '@compta/domain';
import { ApiError } from '../../api/client';
import { AccountPicker } from '../../components/AccountPicker';
import { Field } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount, formatDate } from '../../lib/format';
import {
  accountsQueryKey,
  fetchAccounts,
  fetchSystemAccounts,
  systemAccountsQueryKey,
} from '../chart/queries';
import {
  confirmDocument,
  discardDocument,
  documentsQueryKey,
  fetchDocumentTeif,
  linkDocument,
  missingQueryKey,
  restoreDocument,
} from './queries';

const t = fr.owner.documents.form;
const RATES = [
  { code: 'TVA19', bp: 1900n },
  { code: 'TVA13', bp: 1300n },
  { code: 'TVA7', bp: 700n },
  { code: 'TVA0', bp: 0n },
] as const;
type RateCode = (typeof RATES)[number]['code'];
const STAMP = Money.fromString('1');

/** HT and TVA inside a TTC amount (stamp duty taken out first), to the millime. */
export function splitTtc(ttc: Money, rate: RateCode, stamp: boolean) {
  const base = stamp ? ttc.sub(STAMP) : ttc;
  const bp = RATES.find((r) => r.code === rate)!.bp;
  const scaled = base.millimes * 10000n;
  const den = 10000n + bp;
  let q = scaled / den;
  if ((scaled % den) * 2n >= den) q += 1n;
  const ht = Money.fromMillimes(q);
  return { ht, tva: base.sub(ht) };
}

/** Refreshes everything a booked or moved document changes. */
export function useDocumentsRefresh() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: documentsQueryKey });
    void queryClient.invalidateQueries({ queryKey: missingQueryKey });
    void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
  };
}

/** Text read from a PDF comes in pieces ("7654321C/ A/ M/ 000"): tidy it for display. */
const tidy = (text: string) => text.replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ');

const message = (e: unknown) => (e instanceof ApiError ? e.message : fr.errors.generic);

/** The form beside a receipt: what it is, in plain words, then one click to book it. */
function ReceiptForm({ doc }: { doc: DocumentView }) {
  const toast = useToast();
  const refresh = useDocumentsRefresh();
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const system = useQuery({ queryKey: systemAccountsQueryKey, queryFn: fetchSystemAccounts });
  const s = doc.suggestions;
  const [kind, setKind] = useState<'purchase' | 'sale'>('purchase');
  const [partnerName, setPartnerName] = useState('');
  const [date, setDate] = useState(s.date?.value ?? '');
  const [reference, setReference] = useState('');
  const [total, setTotal] = useState<string | null>(s.totalTtc?.value ?? null);
  const [rate, setRate] = useState<RateCode>('TVA19');
  const [stamp, setStamp] = useState(Boolean(s.notes?.includes('TOTALS_WITH_STAMP')));
  const [chosenAccount, setChosenAccount] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  const roles = useMemo(
    () =>
      Object.fromEntries((system.data ?? []).map((r) => [r.role, r.accountId])) as Partial<
        Record<SystemAccountRole, string>
      >,
    [system.data],
  );
  const accountId =
    chosenAccount ?? roles[kind === 'sale' ? 'DEFAULT_REVENUE' : 'DEFAULT_EXPENSE'] ?? null;
  const classAccounts = (accounts.data ?? []).filter((a) =>
    a.code.startsWith(kind === 'sale' ? '7' : '6'),
  );
  const split = total ? splitTtc(Money.fromString(total), rate, stamp) : null;

  const save = useMutation({
    mutationFn: (post: boolean) => {
      const input: QuickEntryInput = {
        kind,
        date,
        reference: reference.trim(),
        partnerName: partnerName.trim() || null,
        lines: [{ accountId: accountId!, ht: split!.ht.toString(), taxCode: rate, label: null }],
        stamp: stamp ? '1.000' : null,
        rsCode: null,
        totalTtc: total,
      };
      return confirmDocument(doc.id, { kind: 'quick', input, post });
    },
    onSuccess: (_d, post) => {
      toast(post ? t.saved : t.drafted);
      refresh();
    },
    onError: (e) => toast(message(e), 'error'),
  });

  const missingFields = !date || !reference.trim() || !total || !accountId || !split;
  const submit = (post: boolean) => (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (missingFields || split?.ht.isNegative()) return;
    save.mutate(post);
  };
  const need = (ok: unknown) => (tried && !ok ? t.required : undefined);

  return (
    <form className="doc-form" onSubmit={submit(true)} noValidate>
      <fieldset className="field segmented-field">
        <legend>{t.kind}</legend>
        <div className="segmented segmented-2" role="radiogroup">
          {(['purchase', 'sale'] as const).map((k) => (
            <label key={k} className="segment">
              <input
                type="radio"
                name={`kind-${doc.id}`}
                checked={kind === k}
                onChange={() => {
                  setKind(k);
                  setChosenAccount(null);
                }}
              />
              <span>{k === 'purchase' ? t.expense : t.sale}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <Field
        label={kind === 'sale' ? t.client : t.supplier}
        placeholder={t.partnerPlaceholder}
        value={partnerName}
        onChange={(e) => setPartnerName(e.target.value)}
        hint={s.partnerMf ? t.suggested(tidy(s.partnerMf.text)) : undefined}
      />
      <div className="doc-form-row">
        <Field
          label={t.date}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          error={need(date)}
          hint={s.date ? t.suggested(tidy(s.date.text)) : undefined}
        />
        <Field
          label={t.reference}
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          error={need(reference.trim())}
          hint={t.referenceHint}
        />
      </div>
      <div className="doc-form-row">
        <div className="field">
          <label htmlFor={`total-${doc.id}`}>{kind === 'sale' ? t.totalSale : t.total}</label>
          <MoneyInput
            id={`total-${doc.id}`}
            className="money-input"
            value={total}
            onChange={setTotal}
            aria-invalid={Boolean(need(total)) || undefined}
          />
          {need(total) ? (
            <p className="field-error">{need(total)}</p>
          ) : (
            s.totalTtc && <p className="field-hint">{t.suggested(tidy(s.totalTtc.text))}</p>
          )}
        </div>
        <div className="field">
          <label htmlFor={`rate-${doc.id}`}>{t.rate}</label>
          <select
            id={`rate-${doc.id}`}
            className="select"
            value={rate}
            onChange={(e) => setRate(e.target.value as RateCode)}
          >
            {RATES.map((r) => (
              <option key={r.code} value={r.code}>
                {t.rates[r.code]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={stamp} onChange={(e) => setStamp(e.target.checked)} />
        {t.stamp}
      </label>
      {split && (
        <p className="doc-form-split num">
          {t.breakdown(formatAmount(split.ht.toString()), formatAmount(split.tva.toString()))}
        </p>
      )}
      {s.notes?.includes('TOTALS_MISMATCH') && (
        <p className="notice" role="note">
          <Icon name="alert" size={16} />
          {t.mismatchNote}
        </p>
      )}
      <div className="field">
        <span className="doc-field-label" aria-hidden="true">
          {t.account}
        </span>
        <AccountPicker
          label={t.account}
          accounts={classAccounts}
          value={accountId}
          onChange={setChosenAccount}
          invalid={Boolean(need(accountId))}
        />
      </div>

      <div className="doc-form-actions">
        <button type="submit" className="button-primary" disabled={save.isPending}>
          {save.isPending ? t.saving : kind === 'sale' ? t.saveSale : t.saveExpense}
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={save.isPending}
          onClick={() => submit(false)()}
        >
          {t.keepDraft}
        </button>
      </div>
    </form>
  );
}

/** El Fatoora files are already structured: check the notes, then book. */
function TeifForm({ doc }: { doc: DocumentView }) {
  const toast = useToast();
  const refresh = useDocumentsRefresh();
  const preview = useQuery({
    queryKey: [...documentsQueryKey, doc.id, 'teif'],
    queryFn: () => fetchDocumentTeif(doc.id),
  });
  const save = useMutation({
    mutationFn: (post: boolean) => confirmDocument(doc.id, { kind: 'teif', post }),
    onSuccess: (_d, post) => {
      toast(post ? t.saved : t.drafted);
      refresh();
    },
    onError: (e) => toast(message(e), 'error'),
  });
  const notes = preview.data?.review ?? [];
  return (
    <div className="doc-form">
      {preview.error && (
        <p className="notice" role="alert">
          <Icon name="alert" size={16} />
          {message(preview.error)}
        </p>
      )}
      {notes.length > 0 && (
        <ul className="doc-notes">
          {notes.map((n) => (
            <li key={n}>{fr.owner.documents.teifReview[n] ?? n}</li>
          ))}
        </ul>
      )}
      <div className="doc-form-actions">
        <button
          type="button"
          className="button-primary"
          disabled={!preview.data || save.isPending}
          onClick={() => save.mutate(true)}
        >
          {save.isPending ? t.saving : t.saveTeif}
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={!preview.data || save.isPending}
          onClick={() => save.mutate(false)}
        >
          {t.keepDraft}
        </button>
      </div>
    </div>
  );
}

const missingLabel = (m: MissingDocument) =>
  `${formatDate(m.date)}, ${m.kind === 'entry' ? fr.owner.documents.missing.purchase(m.entryNumber) : fr.owner.documents.missing.bank}, ${m.label}, ${formatAmount(m.amount)}`;

/** Joins the document to a purchase or a payment that is already in the books. */
function AttachForm({ doc, missing }: { doc: DocumentView; missing: MissingDocument[] }) {
  const toast = useToast();
  const refresh = useDocumentsRefresh();
  const [target, setTarget] = useState('');
  const link = useMutation({
    mutationFn: () => {
      const [kind, id] = target.split(':') as ['entry' | 'bank_line', string];
      return linkDocument(doc.id, kind === 'entry' ? { entryId: id } : { bankLineId: id });
    },
    onSuccess: () => {
      toast(t.attached);
      refresh();
    },
    onError: (e) => toast(message(e), 'error'),
  });
  if (missing.length === 0) return null;
  return (
    <div className="doc-attach">
      <p className="doc-attach-title">{t.attachTitle}</p>
      <div className="doc-attach-row">
        <label className="visually-hidden" htmlFor={`attach-${doc.id}`}>
          {t.attachTo}
        </label>
        <select
          id={`attach-${doc.id}`}
          className="select"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="">{t.attachPlaceholder}</option>
          {missing.map((m) => (
            <option key={m.id} value={`${m.kind}:${m.id}`}>
              {missingLabel(m)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="button-secondary"
          disabled={!target || link.isPending}
          onClick={() => link.mutate()}
        >
          {t.attach}
        </button>
      </div>
    </div>
  );
}

/** Everything that can be done with one inbox document. */
export function ConfirmDocumentSheet({
  doc,
  missing,
}: {
  doc: DocumentView;
  missing: MissingDocument[];
}) {
  const toast = useToast();
  const refresh = useDocumentsRefresh();
  const discard = useMutation({
    mutationFn: () => discardDocument(doc.id),
    onSuccess: () => {
      refresh();
      toast(t.discarded, 'success', {
        label: t.undo,
        run: () => void restoreDocument(doc.id).then(refresh),
      });
    },
    onError: (e) => toast(message(e), 'error'),
  });
  return (
    <section className="doc-sheet" aria-label={t.title}>
      {doc.kind === 'receipt' ? <ReceiptForm doc={doc} /> : <TeifForm doc={doc} />}
      <AttachForm doc={doc} missing={missing} />
      <button
        type="button"
        className="button-danger-quiet doc-discard"
        disabled={discard.isPending}
        onClick={() => discard.mutate()}
      >
        {t.discard}
      </button>
    </section>
  );
}
