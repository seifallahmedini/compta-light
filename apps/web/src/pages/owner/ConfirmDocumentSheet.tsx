import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import {
  Money,
  type DocumentView,
  type MissingDocument,
  type QuickEntryInput,
  type DocumentProposal,
} from '@compta/domain';
import { ApiError } from '../../api/client';
import { Field } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount } from '../../lib/format';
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
import { CategoryPicker, categoryContext } from './CategoryPicker';
import { ProposalCard } from './ProposalCard';
import { AttachPicker } from './AttachPicker';
import { DeleteDocumentButton } from './DeleteDocument';

const t = fr.owner.documents.form;
export const RATES = [
  { code: 'TVA19', bp: 1900n },
  { code: 'TVA13', bp: 1300n },
  { code: 'TVA7', bp: 700n },
  { code: 'TVA0', bp: 0n },
] as const;
export type RateCode = (typeof RATES)[number]['code'];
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

/** A ticket without a number still needs a reference unique to it. */
export function ticketReference(date: string, docId: string) {
  const d = date
    ? new Date(`${date}T12:00:00`).toLocaleDateString('fr-FR', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : '';
  return `${t.ticketPrefix} ${d} (${docId.slice(0, 4)})`.slice(0, 60);
}

export interface BookValues {
  kind: 'purchase' | 'sale';
  partnerId: string | null;
  partnerName: string;
  date: string;
  reference: string;
  total: string;
  rate: RateCode;
  stamp: boolean;
  accountId: string;
  rsCode: string | null;
}

/** Books a receipt from its values: the same quick entry the accountant's screen makes. */
export function useBook(doc: DocumentView) {
  const toast = useToast();
  const refresh = useDocumentsRefresh();
  return useMutation({
    mutationFn: ({ v, post, remember }: { v: BookValues; post: boolean; remember: boolean }) => {
      const split = splitTtc(Money.fromString(v.total), v.rate, v.stamp);
      const input: QuickEntryInput = {
        kind: v.kind,
        date: v.date,
        reference: v.reference.trim() || ticketReference(v.date, doc.id),
        partnerId: v.partnerId,
        partnerName: v.partnerName.trim() || null,
        lines: [{ accountId: v.accountId, ht: split.ht.toString(), taxCode: v.rate, label: null }],
        stamp: v.stamp ? '1.000' : null,
        rsCode: v.rsCode,
        totalTtc: v.total,
      };
      return confirmDocument(doc.id, { kind: 'quick', input, post, remember });
    },
    onSuccess: (_d, { post }) => {
      toast(post ? t.saved : t.drafted);
      refresh();
    },
    onError: (e) => toast(message(e), 'error'),
  });
}

const RATE_CODES = RATES.map((r) => r.code) as readonly string[];
const asRate = (v: string | undefined): RateCode =>
  v && RATE_CODES.includes(v) ? (v as RateCode) : 'TVA19';

/** The form beside a receipt: what it is, in plain words, started from the proposal. */
function ReceiptForm({ doc, proposal }: { doc: DocumentView; proposal?: DocumentProposal }) {
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const system = useQuery({ queryKey: systemAccountsQueryKey, queryFn: fetchSystemAccounts });
  const book = useBook(doc);
  const s = doc.suggestions;
  const p = proposal;
  const [kind, setKind] = useState<'purchase' | 'sale'>(p?.kind ?? 'purchase');
  const [partnerName, setPartnerName] = useState(p?.partnerName?.value ?? '');
  const [date, setDate] = useState(p?.date?.value ?? s.date?.value ?? '');
  const [reference, setReference] = useState(p?.reference?.value ?? '');
  // A total in another currency is not a dinar amount: the owner enters it.
  const foreign = p?.currency ?? s.currency?.value ?? null;
  const [total, setTotal] = useState<string | null>(
    p?.totalTtc?.value ?? (foreign ? null : (s.totalTtc?.value ?? null)),
  );
  const [rate, setRate] = useState<RateCode>(asRate(p?.taxCode?.value));
  const [stamp, setStamp] = useState(
    p ? p.stamp.value : Boolean(s.notes?.includes('TOTALS_WITH_STAMP')),
  );
  const [chosenAccount, setChosenAccount] = useState<string | null>(p?.accountId?.value ?? null);
  const [remember, setRemember] = useState(!p?.partnerId);
  const [tried, setTried] = useState(false);

  const ctx = useMemo(
    () => categoryContext(accounts.data ?? [], system.data ?? []),
    [accounts.data, system.data],
  );
  const accountId =
    chosenAccount ??
    (kind === 'sale' ? ctx.system.DEFAULT_REVENUE : ctx.system.DEFAULT_EXPENSE) ??
    null;
  const split = total ? splitTtc(Money.fromString(total), rate, stamp) : null;
  // The remembered partner is kept while its name is unchanged.
  const keptPartner = p?.partnerId && partnerName === p.partnerName?.value ? p.partnerId : null;

  const missingFields = !date || !total || !accountId || !split;
  const submit = (post: boolean) => (e?: FormEvent) => {
    e?.preventDefault();
    setTried(true);
    if (missingFields || split?.ht.isNegative()) return;
    book.mutate({
      v: {
        kind,
        partnerId: keptPartner,
        partnerName,
        date,
        reference,
        total: total!,
        rate,
        stamp,
        accountId: accountId!,
        rsCode: keptPartner ? (p?.rsCode ?? null) : null,
      },
      post,
      remember,
    });
  };
  const need = (ok: unknown) => (tried && !ok ? t.required : undefined);
  const unsure = (key: string) => (p?.unsure.includes(key) ? t.unsureField : undefined);

  return (
    <form className="doc-form" onSubmit={submit(true)} noValidate>
      {p && (p.unsure.length > 0 || p.missing.some((m) => m !== 'reference')) && (
        <p className="notice" role="note">
          <Icon name="alert" size={16} />
          {t.checkNote}
        </p>
      )}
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
        hint={
          keptPartner
            ? t.knownPartner
            : s.partnerMf
              ? t.suggested(tidy(s.partnerMf.text))
              : undefined
        }
      />
      <div className="doc-form-row">
        <Field
          label={t.date}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          error={need(date) ?? unsure('date')}
          hint={s.date ? t.suggested(tidy(s.date.text)) : undefined}
        />
        <Field
          label={t.reference}
          value={reference}
          onChange={(e) => setReference(e.target.value)}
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
            aria-invalid={Boolean(need(total) ?? unsure('totalTtc')) || undefined}
          />
          {need(total) || unsure('totalTtc') ? (
            <p className="field-error">{need(total) ?? unsure('totalTtc')}</p>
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
      {foreign && (
        <p className="notice" role="note">
          <Icon name="alert" size={16} />
          {t.foreignNote(foreign, s.totalTtc ? formatAmount(s.totalTtc.value) : '?')}
        </p>
      )}
      {s.notes?.includes('TOTALS_MISMATCH') && (
        <p className="notice" role="note">
          <Icon name="alert" size={16} />
          {t.mismatchNote}
        </p>
      )}
      <CategoryPicker
        id={`category-${doc.id}`}
        kind={kind}
        accountId={accountId}
        onChange={setChosenAccount}
        accounts={accounts.data ?? []}
        ctx={ctx}
        invalid={Boolean(need(accountId))}
      />
      {partnerName.trim() && (
        <label className="check">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          {kind === 'sale' ? t.rememberClient : t.rememberSupplier}
        </label>
      )}

      <div className="doc-form-actions">
        <button type="submit" className="button-primary" disabled={book.isPending}>
          {book.isPending ? t.saving : kind === 'sale' ? t.saveSale : t.saveExpense}
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={book.isPending}
          onClick={() => submit(false)()}
        >
          {t.keepDraft}
        </button>
      </div>
    </form>
  );
}

/** A receipt opens on its summary when everything needed was found; otherwise on the form. */
function ReceiptPanel({ doc }: { doc: DocumentView }) {
  const p = doc.proposal;
  const [editing, setEditing] = useState(!p?.ready);
  if (!p || editing) return <ReceiptForm doc={doc} proposal={p} />;
  return <ProposalCard doc={doc} proposal={p} onEdit={() => setEditing(true)} />;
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

/** Joins the document to a purchase or a payment that is already in the books. */
function AttachForm({ doc, missing }: { doc: DocumentView; missing: MissingDocument[] }) {
  const toast = useToast();
  const refresh = useDocumentsRefresh();
  const link = useMutation({
    mutationFn: (m: MissingDocument) =>
      linkDocument(doc.id, m.kind === 'entry' ? { entryId: m.id } : { bankLineId: m.id }),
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
      <AttachPicker
        id={`attach-${doc.id}`}
        items={missing}
        busy={link.isPending}
        onAttach={(m) => link.mutate(m)}
      />
    </div>
  );
}

/** Everything that can be done with one inbox document. */
export function ConfirmDocumentSheet({
  doc,
  missing,
  read,
}: {
  doc: DocumentView;
  missing: MissingDocument[];
  /** Reads (or reads again) this receipt with the AI model; absent when reading is off. */
  read?: { run: () => void; busy: boolean };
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
      {read && (
        <button
          type="button"
          className="button-secondary button-small doc-read"
          disabled={read.busy}
          onClick={read.run}
        >
          {read.busy
            ? fr.owner.documents.reading
            : doc.suggestions.ai
              ? fr.owner.documents.readAgain
              : fr.owner.documents.readNow}
        </button>
      )}
      {doc.kind === 'receipt' ? (
        // A reading that lands while the document is open starts the panel again from it.
        <ReceiptPanel
          key={`${doc.suggestions.ai?.at ?? 'text'}-${doc.proposal?.ready ?? false}`}
          doc={doc}
        />
      ) : (
        <TeifForm doc={doc} />
      )}
      <AttachForm doc={doc} missing={missing} />
      <div className="doc-remove">
        <button
          type="button"
          className="button-danger-quiet"
          disabled={discard.isPending}
          onClick={() => discard.mutate()}
        >
          {t.discard}
        </button>
        <DeleteDocumentButton doc={doc} onDeleted={refresh} />
      </div>
    </section>
  );
}
