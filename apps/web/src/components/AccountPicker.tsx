import { useId, useMemo, useRef, useState } from 'react';
import type { Account } from '@compta/domain';
import { fr } from '../i18n/fr';
import { normalize } from '../pages/chart/queries';

interface AccountPickerProps {
  accounts: Account[];
  value: string | null;
  onChange: (accountId: string | null) => void;
  label: string;
  invalid?: boolean;
  autoFocus?: boolean;
  /** Also offer summary accounts (reports); entry lines only take postable ones. */
  includeSummary?: boolean;
  placeholder?: string;
}

/**
 * Combobox for postable accounts. Type a number or words of the label; arrows + Enter choose.
 * Typing an exact account number and leaving the field (Tab) picks it, as accountants expect.
 */
export function AccountPicker({
  accounts,
  value,
  onChange,
  label,
  invalid,
  autoFocus,
  includeSummary = false,
  placeholder,
}: AccountPickerProps) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const selected = accounts.find((a) => a.id === value);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const open = query !== null;
  const display = selected ? `${selected.code} ${selected.label}` : '';

  const options = useMemo(() => {
    const postable = accounts.filter((a) => (includeSummary || a.isPostable) && !a.isArchived);
    const q = normalize((query ?? '').trim());
    if (!q) return postable.slice(0, 8);
    const words = q.split(/\s+/);
    return postable
      .filter((a) => {
        const hay = normalize(`${a.code} ${a.label}`);
        return words.every((w) => hay.includes(w));
      })
      .sort(
        (a, b) =>
          Number(b.code.startsWith(q)) - Number(a.code.startsWith(q)) ||
          a.code.localeCompare(b.code),
      )
      .slice(0, 8);
  }, [accounts, query]);

  const choose = (account: Account) => {
    onChange(account.id);
    setQuery(null);
  };

  const commitOnLeave = () => {
    if (query === null) return;
    const q = query.trim();
    const exact = accounts.find(
      (a) => a.code === q && (includeSummary || a.isPostable) && !a.isArchived,
    );
    if (exact) onChange(exact.id);
    else if (q === '') onChange(null);
    setQuery(null);
  };

  return (
    <div className="combo">
      <input
        ref={input}
        role="combobox"
        aria-label={label}
        aria-expanded={open && options.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        className="combo-input"
        placeholder={placeholder ?? fr.entries.accountPlaceholder}
        autoComplete="off"
        autoFocus={autoFocus}
        value={open ? query : display}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!open) setQuery('');
            setActive((i) => Math.min(i + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && open && options[active]) {
            e.preventDefault();
            choose(options[active]);
          } else if (e.key === 'Escape' && open) {
            e.preventDefault();
            setQuery(null);
          }
        }}
        onBlur={commitOnLeave}
        title={display || undefined}
      />
      {open && (
        <ul id={listId} role="listbox" className="combo-list">
          {options.map((a, i) => (
            <li
              key={a.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className="combo-option"
              onMouseDown={(e) => {
                e.preventDefault();
                choose(a);
              }}
              onMouseMove={() => setActive(i)}
            >
              <span className="num combo-code">{a.code}</span>
              <span className="combo-label">{a.label}</span>
            </li>
          ))}
          {options.length === 0 && <li className="combo-empty">{fr.entries.noAccount}</li>}
        </ul>
      )}
    </div>
  );
}
