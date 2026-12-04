import { useEffect, useState, type InputHTMLAttributes } from 'react';
import { Money } from '@compta/domain';
import { formatAmount } from '../lib/format';

interface MoneyInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type'
> {
  /** Canonical amount ("1234.500") or null when empty. */
  value: string | null;
  onChange: (value: string | null) => void;
}

/**
 * Amount field for French typing: "1 234,5", "1234.5" and "1.234,50" all mean 1 234,500 DT.
 * Shows the formatted amount when not focused; an entry that is not an amount is marked invalid.
 */
export function MoneyInput({ value, onChange, onBlur, onFocus, ...input }: MoneyInputProps) {
  const [text, setText] = useState(formatAmount(value));
  const [focused, setFocused] = useState(false);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    if (!focused) setText(formatAmount(value));
  }, [value, focused]);

  return (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      className="money-input num"
      aria-invalid={invalid || undefined}
      {...input}
      value={text}
      onFocus={(e) => {
        setFocused(true);
        onFocus?.(e);
      }}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        if (!next.trim()) {
          setInvalid(false);
          onChange(null);
          return;
        }
        const parsed = Money.parseInput(next);
        setInvalid(parsed === null || parsed.isNegative());
        if (parsed && !parsed.isNegative()) onChange(parsed.isZero() ? null : parsed.toString());
      }}
      onBlur={(e) => {
        setFocused(false);
        if (!invalid) setText(formatAmount(value));
        onBlur?.(e);
      }}
    />
  );
}
