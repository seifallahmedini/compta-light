import type { InvoiceParty, InvoiceView } from '@compta/domain';
import { useId } from 'react';
import { fr } from '../../i18n/fr';
import { formatAmount, formatDate } from '../../lib/format';

const t = fr.invoice;

interface Props {
  view: InvoiceView;
  /** Smaller type for the side column of quick entry. */
  compact?: boolean;
}

/**
 * An InvoiceView laid out as a paper invoice. Every value is rendered as React text (D6): names
 * and labels typed by people or read from a supplier's file never become HTML. The only image
 * is the TTN CEV, already checked to be a small PNG and shown through a data URI (D5).
 */
export function InvoiceDocument({ view, compact = false }: Props) {
  const missingId = useId();
  const hasQty = view.lines.some((l) => l.quantity);
  const hasUnit = view.lines.some((l) => l.unitPrice);
  const signingTime = view.signingTime ? formatDateTime(view.signingTime) : null;

  return (
    <article
      className={`invoice-paper${compact ? ' invoice-paper--compact' : ''}`}
      aria-label={`${view.title} ${view.number.trim() || t.noNumber}`.trim()}
    >
      <p className="invoice-paper__tag" title={view.source === 'teif' ? t.teifHint : t.controlHint}>
        {t.controlView}
      </p>

      <header className="invoice-paper__head">
        <h2 className="invoice-paper__title">{view.title}</h2>
        <dl className="invoice-paper__meta">
          <div>
            <dt>{t.number}</dt>
            <dd dir="auto">{view.number.trim() || t.noNumber}</dd>
          </div>
          <div>
            <dt>{t.date}</dt>
            <dd>{formatDate(view.date)}</dd>
          </div>
        </dl>
      </header>

      {view.source === 'reduced' && <p className="invoice-paper__note">{t.reduced}</p>}

      <div className="invoice-paper__parties">
        <Party heading={t.seller} party={view.seller} />
        <Party heading={t.buyer} party={view.buyer} />
      </div>

      <table className="invoice-paper__lines">
        <caption className="visually-hidden">{t.linesCaption}</caption>
        <thead>
          <tr>
            <th scope="col">{t.designation}</th>
            {hasQty && (
              <th scope="col" className="num">
                {t.quantity}
              </th>
            )}
            {hasUnit && (
              <th scope="col" className="num">
                {t.unitPrice}
              </th>
            )}
            <th scope="col" className="tax">
              {t.tax}
            </th>
            <th scope="col" className="num">
              {t.amountHt}
            </th>
          </tr>
        </thead>
        <tbody>
          {view.lines.length === 0 ? (
            <tr>
              <td colSpan={3 + Number(hasQty) + Number(hasUnit)} className="invoice-paper__empty">
                {t.noLines}
              </td>
            </tr>
          ) : (
            view.lines.map((l, i) => (
              <tr key={i}>
                <td dir="auto">{l.label}</td>
                {hasQty && <td className="num">{l.quantity?.replace('.', ',') ?? ''}</td>}
                {hasUnit && <td className="num">{formatAmount(l.unitPrice)}</td>}
                <td className="tax">{l.taxLabel ?? ''}</td>
                <td className="num">{formatAmount(l.ht)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      <div className="invoice-paper__bottom">
        {view.taxes.length > 0 && (
          <table className="invoice-paper__taxes">
            <caption>{t.taxesCaption}</caption>
            <thead>
              <tr>
                <th scope="col">{t.tax}</th>
                <th scope="col" className="num">
                  {t.base}
                </th>
                <th scope="col" className="num">
                  {t.taxAmount}
                </th>
              </tr>
            </thead>
            <tbody>
              {view.taxes.map((x) => (
                <tr key={x.label}>
                  <td>{x.label}</td>
                  <td className="num">{formatAmount(x.base)}</td>
                  <td className="num">{formatAmount(x.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <table className="invoice-paper__totals">
          <caption className="visually-hidden">{t.totalsCaption}</caption>
          <tbody>
            <Row label={t.totalHt} value={view.totalHt} />
            {view.otherTaxes.map((x) => (
              <Row key={x.name} label={x.name} value={x.amount} />
            ))}
            <Row label={t.totalTva} value={view.totalTva} />
            <Row label={t.stamp} value={view.stamp} />
            <Row label={t.totalTtc} value={view.totalTtc} strong />
            {view.withholding && (
              <>
                <Row
                  label={t.withholding}
                  detail={view.withholding.label}
                  value={`-${view.withholding.amount}`}
                />
                <Row label={t.net} value={view.net} strong />
              </>
            )}
          </tbody>
        </table>
      </div>

      <p className="invoice-paper__words">{t.words(view.amountInWords)}</p>
      <p className="invoice-paper__currency">{t.currency}</p>

      {(view.ttnRef || view.cev || view.signed) && (
        <footer className="invoice-paper__ttn">
          {view.cev && (
            <img src={`data:image/png;base64,${view.cev}`} alt={t.cevAlt} width={88} height={88} />
          )}
          <dl>
            {view.ttnRef && (
              <div>
                <dt>{t.ttnRef}</dt>
                <dd className="invoice-paper__ref">{view.ttnRef}</dd>
              </div>
            )}
            {view.signed && (
              <div>
                <dd>
                  {t.signed}
                  {signingTime && ` ${t.signingTime(signingTime)}`}
                </dd>
              </div>
            )}
          </dl>
        </footer>
      )}

      {view.missing.length > 0 && (
        <aside className="invoice-paper__missing" aria-labelledby={missingId}>
          <h3 id={missingId}>{t.missingTitle}</h3>
          <ul aria-labelledby={missingId}>
            {view.missing.map((m) => (
              <li key={m}>{t.missing[m]}</li>
            ))}
          </ul>
        </aside>
      )}
    </article>
  );
}

function Party({ heading, party }: { heading: string; party: InvoiceParty }) {
  return (
    <section className="invoice-paper__party">
      <h3>{heading}</h3>
      {party.name ? (
        <p className="invoice-paper__party-name" dir="auto">
          {party.name}
        </p>
      ) : (
        <p className="invoice-paper__party-unknown">{t.unknownParty}</p>
      )}
      {party.mf && <p className="invoice-paper__mf">{t.mf(party.mf)}</p>}
      {party.address && <p dir="auto">{party.address}</p>}
    </section>
  );
}

function Row({
  label,
  detail,
  value,
  strong,
}: {
  label: string;
  detail?: string;
  value: string;
  strong?: boolean;
}) {
  const Cell = strong ? 'strong' : 'span';
  const negative = value.startsWith('-');
  return (
    <tr className={strong ? 'invoice-paper__total' : undefined}>
      <th scope="row" dir="auto">
        <Cell>{label}</Cell>
        {detail && <span className="invoice-paper__row-detail">{detail}</span>}
      </th>
      <td className="num">
        <Cell>{negative ? `− ${formatAmount(value.slice(1))}` : formatAmount(value)}</Cell>
      </td>
    </tr>
  );
}

/** "2027-01-15T09:58:12Z" or "2027-01-15T10:32" → "15/01/2027 à 09:58". */
function formatDateTime(iso: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(iso);
  return m ? `${formatDate(m[1]!)} à ${m[2]}` : iso;
}
