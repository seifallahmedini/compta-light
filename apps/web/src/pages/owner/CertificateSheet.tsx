import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import {
  Money,
  type CertificateProposal,
  type CertificateSuggestions,
  type ConfirmCertificateInput,
  type DocumentView,
} from '@compta/domain';
import { ApiError } from '../../api/client';
import { Modal } from '../../components/Modal';
import { Loading } from '../../components/Loading';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { formatAmount } from '../../lib/format';
import { longDate } from './explainForecast';
import { confirmCertificate, documentsQueryKey, fetchCertificateProposal } from './queries';

const t = fr.owner.month.cert;
const dt = (v: string) => `${formatAmount(v)} DT`;

/** "1 000,5" → "1000.5": what the API accepts. */
const decimal = (v: string) => v.replace(/\s/g, '').replace(',', '.');
const percentFromBp = (bp: string | undefined) =>
  bp ? String(Number(bp) / 100).replace('.', ',') : '';
const bpFromPercent = (p: string) => Math.round(Number(decimal(p)) * 100);

const safeMoney = (v: string) => {
  try {
    return Money.fromString(decimal(v));
  } catch {
    return null;
  }
};

type Key = keyof Omit<CertificateSuggestions, 'notes'>;
const unsure = (r: CertificateSuggestions, k: Key) => {
  const c = r[k]?.confidence;
  return c === 'low' || c === 'medium';
};

/** A clear reading: every figure read with confidence, nothing flagged, one sale to attach to. */
export function isReady(p: CertificateProposal): boolean {
  const r = p.reading;
  const needed: Key[] = ['payerName', 'base', 'rateBp', 'amount'];
  if (!needed.every((k) => r[k]?.value)) return false;
  if ((r.notes?.length ?? 0) > 0) return false;
  const keys = Object.keys(r).filter((k) => k !== 'notes') as Key[];
  if (keys.some((k) => unsure(r, k))) return false;
  return p.candidates.length === 0 || p.suggestedEntryId !== null;
}

function CertField({
  label,
  value,
  onChange,
  check,
  readText,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  check: boolean;
  readText?: string;
  inputMode?: 'decimal' | 'text';
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        value={value}
        inputMode={inputMode}
        onChange={(e) => onChange(e.target.value)}
        aria-describedby={check || readText ? `${id}-note` : undefined}
      />
      {(check || readText) && (
        <p id={`${id}-note`} className="field-hint">
          {check && <span className="slip-check">{t.check}</span>}
          {check && readText ? ' ' : ''}
          {readText}
        </p>
      )}
    </div>
  );
}

function Body({
  doc,
  p,
  onClose,
}: {
  doc: DocumentView;
  p: CertificateProposal;
  onClose: () => void;
}) {
  const r = p.reading;
  const [editing, setEditing] = useState(!isReady(p));
  const [payerName, setPayerName] = useState(r.payerName?.value ?? p.payer?.name ?? '');
  const [payerMf, setPayerMf] = useState(r.payerMf?.value ?? '');
  const [date, setDate] = useState(r.date?.value ?? '');
  const [reference, setReference] = useState(r.reference?.value ?? '');
  const [base, setBase] = useState(r.base?.value.replace('.', ',') ?? '');
  const [rate, setRate] = useState(percentFromBp(r.rateBp?.value));
  const [amount, setAmount] = useState(r.amount?.value.replace('.', ',') ?? '');
  const [entryId, setEntryId] = useState<string | null>(p.suggestedEntryId);
  const [error, setError] = useState<string | null>(null);
  const client = useQueryClient();
  const toast = useToast();

  const save = useMutation({
    mutationFn: () => {
      const body: ConfirmCertificateInput = {
        payerPartnerId: p.payer?.partnerId ?? null,
        payerName: payerName.trim(),
        payerMf: payerMf.trim() || null,
        month: p.month,
        date: date.trim() || null,
        reference: reference.trim() || null,
        base: decimal(base),
        rateBp: bpFromPercent(rate),
        amount: decimal(amount),
        entryId,
      };
      return confirmCertificate(doc.id, body);
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['owner'] });
      await client.invalidateQueries({ queryKey: documentsQueryKey });
      toast(t.recorded);
      onClose();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : fr.errors.generic),
  });

  const chosen = p.candidates.find((c) => c.entryId === entryId) ?? null;
  const certified = safeMoney(amount);
  const booked = chosen ? safeMoney(chosen.amount) : null;
  const differs = Boolean(certified && booked && !certified.equals(booked));
  const canSave =
    payerName.trim() && safeMoney(base) && safeMoney(amount) && bpFromPercent(rate) > 0;

  const mismatch = differs && chosen && (
    <div className="cert-mismatch" role="note">
      <p className="cert-mismatch-title">{t.mismatchTitle}</p>
      <p>
        {t.booked} : <span className="num">{dt(chosen.amount)}</span>
      </p>
      <p>
        {t.certified} : <span className="num">{dt(decimal(amount))}</span>
      </p>
      <p>{t.mismatchNote}</p>
    </div>
  );

  const actions = (
    <div className="doc-form-actions">
      <button
        type="button"
        className="button-primary"
        disabled={save.isPending || !canSave}
        onClick={() => {
          setError(null);
          save.mutate();
        }}
      >
        {save.isPending ? t.saving : t.save}
      </button>
      {!editing && (
        <button type="button" className="button-secondary" onClick={() => setEditing(true)}>
          {t.edit}
        </button>
      )}
      <button type="button" className="link-button" onClick={onClose}>
        {t.cancel}
      </button>
    </div>
  );

  if (!editing) {
    return (
      <>
        <section className="slip" aria-label={t.title}>
          <div className="slip-head">
            <div>
              <p className="slip-who">{payerName}</p>
              <p className="slip-sub">{payerMf}</p>
            </div>
            <p className="slip-amount num">{dt(decimal(amount))}</p>
          </div>
          <dl className="slip-rows">
            {date && (
              <div className="slip-row">
                <dt>{t.date}</dt>
                <dd>
                  <span className="slip-value">{longDate(date)}</span>
                </dd>
              </div>
            )}
            {reference && (
              <div className="slip-row">
                <dt>{t.reference}</dt>
                <dd>
                  <span className="slip-value">{reference}</span>
                </dd>
              </div>
            )}
            <div className="slip-row">
              <dt>{t.baseShort}</dt>
              <dd>
                <span className="slip-value num">
                  {dt(decimal(base))}, {rate}&nbsp;%
                </span>
              </dd>
            </div>
            {chosen && (
              <div className="slip-row">
                <dt>{t.sale}</dt>
                <dd>
                  <span className="slip-value">
                    {t.saleLine(longDate(chosen.date), chosen.label, dt(chosen.amount))}
                  </span>
                </dd>
              </div>
            )}
          </dl>
        </section>
        {mismatch}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        {actions}
      </>
    );
  }

  return (
    <form
      className="cert-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) save.mutate();
      }}
    >
      {Object.keys(r).filter((k) => k !== 'notes').length === 0 && (
        <p className="notice" role="note">
          {t.noReading}
        </p>
      )}
      <CertField
        label={t.payer}
        value={payerName}
        onChange={setPayerName}
        check={unsure(r, 'payerName')}
        readText={r.payerName ? t.readOn(r.payerName.text) : undefined}
      />
      <CertField
        label={t.payerMf}
        value={payerMf}
        onChange={setPayerMf}
        check={unsure(r, 'payerMf')}
      />
      <CertField label={t.date} value={date} onChange={setDate} check={unsure(r, 'date')} />
      <CertField
        label={t.reference}
        value={reference}
        onChange={setReference}
        check={unsure(r, 'reference')}
      />
      <CertField
        label={t.base}
        value={base}
        onChange={setBase}
        inputMode="decimal"
        check={unsure(r, 'base')}
        readText={r.base ? t.readOn(r.base.text) : undefined}
      />
      <CertField
        label={t.rate}
        value={rate}
        onChange={setRate}
        inputMode="decimal"
        check={unsure(r, 'rateBp')}
        readText={r.rateBp ? t.readOn(r.rateBp.text) : undefined}
      />
      <CertField
        label={t.amount}
        value={amount}
        onChange={setAmount}
        inputMode="decimal"
        check={unsure(r, 'amount')}
        readText={r.amount ? t.readOn(r.amount.text) : undefined}
      />
      {p.candidates.length > 0 && (
        <fieldset className="cert-sales">
          <legend>{t.salePick}</legend>
          {p.candidates.map((c) => (
            <label key={c.entryId} className="cert-sale">
              <input
                type="radio"
                name="sale"
                checked={entryId === c.entryId}
                onChange={() => setEntryId(c.entryId)}
              />
              <span>{t.saleLine(longDate(c.date), c.label, dt(c.amount))}</span>
            </label>
          ))}
          <label className="cert-sale">
            <input type="radio" name="sale" checked={false} onChange={() => setEntryId(null)} />
            <span>{t.saleNone}</span>
          </label>
        </fieldset>
      )}
      {mismatch}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {actions}
    </form>
  );
}

/** The sheet for one uploaded certificate: a one-tap card when the reading is clear, else the fields. */
export function CertificateSheet({ doc, onClose }: { doc: DocumentView; onClose: () => void }) {
  const proposal = useQuery({
    queryKey: ['owner', 'certificate', doc.id],
    queryFn: () => fetchCertificateProposal(doc.id),
  });
  return (
    <Modal title={t.title} text={doc.originalName} onClose={onClose}>
      {proposal.data ? (
        <Body doc={doc} p={proposal.data} onClose={onClose} />
      ) : (
        <Loading query={proposal} />
      )}
    </Modal>
  );
}
