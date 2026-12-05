import { useId, useMemo, useState } from 'react';
import { formatMf, type Partner } from '@compta/domain';
import { fr } from '../i18n/fr';
import { normalize } from '../pages/chart/queries';

interface PartnerPickerProps {
  partners: Partner[];
  value: string | null;
  onChange: (partner: Partner | null) => void;
  /** Offer to create a partner with the typed name. */
  onCreate: (name: string) => void;
  label: string;
  id?: string;
}

/** Combobox over customers or suppliers: name or matricule fiscal; last option creates one. */
export function PartnerPicker({
  partners,
  value,
  onChange,
  onCreate,
  label,
  id,
}: PartnerPickerProps) {
  const t = fr.quick;
  const listId = useId();
  const selected = partners.find((p) => p.id === value);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const open = query !== null;

  const options = useMemo(() => {
    const q = normalize((query ?? '').trim());
    const mfQ = (query ?? '').toUpperCase().replace(/[\s/.-]/g, '');
    const list = q
      ? partners.filter(
          (p) =>
            normalize(p.name).includes(q) || (mfQ.length >= 3 && p.matriculeFiscal?.includes(mfQ)),
        )
      : partners;
    return list.slice(0, 8);
  }, [partners, query]);
  const typed = (query ?? '').trim();
  const canCreate =
    typed.length >= 2 && !partners.some((p) => normalize(p.name) === normalize(typed));
  const count = options.length + (canCreate ? 1 : 0);

  const choose = (i: number) => {
    if (i < options.length) onChange(options[i]!);
    else if (canCreate) onCreate(typed);
    setQuery(null);
  };

  return (
    <div className="combo">
      <input
        id={id}
        role="combobox"
        aria-label={id ? undefined : label}
        aria-expanded={open && count > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && count ? `${listId}-${active}` : undefined}
        className="combo-input field-like"
        placeholder={t.partnerPlaceholder}
        autoComplete="off"
        value={open ? query : (selected?.name ?? '')}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!open) setQuery('');
            setActive((i) => Math.min(i + 1, count - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && open && count) {
            e.preventDefault();
            choose(active);
          } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            setQuery(null);
          }
        }}
        onBlur={() => {
          if (query !== null && query.trim() === '') onChange(null);
          setQuery(null);
        }}
      />
      {open && (
        <ul id={listId} role="listbox" className="combo-list">
          {options.map((p, i) => (
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className="combo-option"
              onMouseDown={(e) => (e.preventDefault(), choose(i))}
              onMouseMove={() => setActive(i)}
            >
              <span className="combo-label">{p.name}</span>
              {p.matriculeFiscal && (
                <span className="num combo-meta">{formatMf(p.matriculeFiscal)}</span>
              )}
            </li>
          ))}
          {canCreate && (
            <li
              id={`${listId}-${options.length}`}
              role="option"
              aria-selected={active === options.length}
              className="combo-option combo-create"
              onMouseDown={(e) => (e.preventDefault(), choose(options.length))}
              onMouseMove={() => setActive(options.length)}
            >
              {t.partnerCreate(typed)}
            </li>
          )}
          {count === 0 && <li className="combo-empty">{t.partnerNone}</li>}
        </ul>
      )}
    </div>
  );
}
