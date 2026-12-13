import { useMemo, useState } from 'react';
import type { MissingDocument } from '@compta/domain';
import { fr } from '../../i18n/fr';
import { formatAmount, formatDate } from '../../lib/format';

const t = fr.owner.documents.form;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** "Papeterie", "120", "18/11": finds a purchase or a payment by any of what you remember. */
function matches(m: MissingDocument, query: string) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  const hay = norm(
    `${m.label} ${m.entryNumber ?? ''} ${formatAmount(m.amount)} ${m.amount} ${formatDate(m.date)}`,
  );
  return words.every((w) => hay.includes(w));
}

/** A searchable list of what still lacks a document; one choice, then "Joindre". */
export function AttachPicker({
  id,
  items,
  onAttach,
  busy,
}: {
  id: string;
  items: MissingDocument[];
  onAttach: (item: MissingDocument) => void;
  busy: boolean;
}) {
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const shown = useMemo(() => items.filter((m) => matches(m, query)).slice(0, 6), [items, query]);
  const selected = items.find((m) => m.id === chosen) ?? null;
  return (
    <div className="attach-picker">
      <label htmlFor={id}>{t.attachTo}</label>
      <input
        id={id}
        type="search"
        className="input attach-search"
        placeholder={t.attachSearch}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setChosen(null);
        }}
      />
      {shown.length === 0 ? (
        <p className="field-hint">{t.attachNone}</p>
      ) : (
        <ul className="attach-list" role="listbox" aria-label={t.attachResults}>
          {shown.map((m) => (
            <li
              key={m.id}
              role="option"
              aria-selected={m.id === chosen}
              tabIndex={0}
              onClick={() => setChosen(m.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setChosen(m.id);
                }
              }}
            >
              <span className="attach-label">{m.label}</span>
              <span className="attach-meta num">
                {formatDate(m.date)},{' '}
                {m.kind === 'entry'
                  ? fr.owner.documents.missing.purchase(m.entryNumber)
                  : fr.owner.documents.missing.bank}
              </span>
              <span className="attach-amount num">{formatAmount(m.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="button-secondary"
        disabled={!selected || busy}
        onClick={() => selected && onAttach(selected)}
      >
        {t.attach}
      </button>
    </div>
  );
}
