import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { DocumentProposal, DocumentView } from '@compta/domain';
import { fr } from '../../i18n/fr';
import { formatAmount } from '../../lib/format';
import {
  accountsQueryKey,
  fetchAccounts,
  fetchSystemAccounts,
  systemAccountsQueryKey,
} from '../chart/queries';
import { categoryContext, categoryLabel } from './CategoryPicker';
import { ticketReference, useBook, type RateCode } from './ConfirmDocumentSheet';

const t = fr.owner.documents.card;

const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

type Conf = 'high' | 'medium' | 'low' | undefined;

/** One line of the slip: the value, marked when it should be checked. */
function Row({ label, value, confidence }: { label: string; value: string; confidence?: Conf }) {
  const check = confidence === 'medium' || confidence === 'low';
  return (
    <div className="slip-row" data-check={check || undefined}>
      <dt>{label}</dt>
      <dd>
        <span className="slip-value">{value}</span>
        {check && <span className="slip-check">{t.check}</span>}
      </dd>
    </div>
  );
}

/**
 * What confirming will book, read like the slip itself: who and how much on one line, then the
 * date, number and category. "Valider" books it as is; "Modifier" opens the fields.
 */
export function ProposalCard({
  doc,
  proposal: p,
  onEdit,
}: {
  doc: DocumentView;
  proposal: DocumentProposal;
  onEdit: () => void;
}) {
  const accounts = useQuery({ queryKey: accountsQueryKey, queryFn: fetchAccounts });
  const system = useQuery({ queryKey: systemAccountsQueryKey, queryFn: fetchSystemAccounts });
  const ctx = useMemo(
    () => categoryContext(accounts.data ?? [], system.data ?? []),
    [accounts.data, system.data],
  );
  const book = useBook(doc);
  const date = p.date!.value;
  const reference = p.reference?.value ?? ticketReference(date, doc.id);
  const rate = (p.taxCode?.value ?? 'TVA19') as RateCode;
  const go = (post: boolean) =>
    book.mutate({
      v: {
        kind: p.kind,
        partnerId: p.partnerId,
        partnerName: p.partnerName!.value,
        date,
        reference,
        total: p.totalTtc!.value,
        rate,
        stamp: p.stamp.value,
        accountId: p.accountId!.value,
        rsCode: p.rsCode,
      },
      post,
      remember: !p.partnerId,
    });

  return (
    <section className="slip" aria-label={t.title}>
      <div className="slip-head">
        <div>
          <p className="slip-who">{p.partnerName!.value}</p>
          <p className="slip-sub">
            {p.partnerId
              ? p.kind === 'sale'
                ? t.knownClient
                : t.knownSupplier
              : p.kind === 'sale'
                ? t.newClient
                : t.newPartner}
          </p>
        </div>
        <p className="slip-amount num">{formatAmount(p.totalTtc!.value)} DT</p>
      </div>
      <dl className="slip-rows">
        <Row label={t.date} value={longDate(date)} confidence={p.date!.confidence} />
        <Row
          label={t.reference}
          value={p.reference?.value ?? t.noNumber}
          confidence={p.reference?.confidence}
        />
        <Row
          label={t.category}
          value={categoryLabel(p.accountId!.value, p.kind, ctx, accounts.data ?? [])}
          confidence={p.accountId!.source === 'default' ? 'medium' : undefined}
        />
        <Row
          label={t.vat}
          value={`${fr.owner.documents.form.rates[rate]}${p.stamp.value ? t.withStamp : ''}`}
          confidence={p.taxCode?.confidence}
        />
      </dl>
      <div className="doc-form-actions">
        <button
          type="button"
          className="button-primary"
          disabled={book.isPending}
          onClick={() => go(true)}
        >
          {book.isPending ? fr.owner.documents.form.saving : t.validate}
        </button>
        <button type="button" className="button-secondary" onClick={onEdit}>
          {t.edit}
        </button>
        <button
          type="button"
          className="link-button"
          disabled={book.isPending}
          onClick={() => go(false)}
        >
          {fr.owner.documents.form.keepDraft}
        </button>
      </div>
    </section>
  );
}
