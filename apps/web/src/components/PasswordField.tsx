import { useId, useState, type InputHTMLAttributes } from 'react';
import { fr } from '../i18n/fr';
import { Icon } from './Icon';

interface PasswordFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  hint?: string;
  error?: string;
  /** Shows a strength meter (sign-up). */
  showStrength?: boolean;
}

export type Strength = 'empty' | 'weak' | 'ok' | 'strong';

export function passwordStrength(value: string): Strength {
  if (!value) return 'empty';
  if (value.length < 10) return 'weak';
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(value)).length;
  return value.length >= 14 && variety >= 3 ? 'strong' : 'ok';
}

/** Password input with a show/hide toggle, a caps-lock warning and an optional strength meter. */
export function PasswordField({ label, hint, error, showStrength, ...input }: PasswordFieldProps) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const t = fr.password;
  const value = typeof input.value === 'string' ? input.value : '';
  const strength = passwordStrength(value);
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`, capsLock && `${id}-caps`]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-with-action">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          onKeyUp={(e) => setCapsLock(e.getModifierState('CapsLock'))}
          {...input}
        />
        <button
          type="button"
          className="input-action"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? t.hide : t.show}
          aria-pressed={visible}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} size={18} />
        </button>
      </div>
      {showStrength && strength !== 'empty' && (
        <div className="strength" data-strength={strength}>
          <span className="strength-bar" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span className="strength-label" aria-live="polite">
            {t.strength[strength]}
          </span>
        </div>
      )}
      {hint && (
        <p id={`${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {capsLock && (
        <p id={`${id}-caps`} className="field-warning">
          {t.capsLock}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
