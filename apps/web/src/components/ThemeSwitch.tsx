import { useEffect, useState } from 'react';
import { fr } from '../i18n/fr';
import { readPreference, setPreference, type ThemePreference } from '../lib/theme';

const OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: fr.theme.system },
  { value: 'light', label: fr.theme.light },
  { value: 'dark', label: fr.theme.dark },
];

/** Three-way theme choice (system / light / dark), saved in this browser. */
export function ThemeSwitch({ className }: { className?: string }) {
  const [preference, setPref] = useState<ThemePreference>(readPreference);

  useEffect(() => {
    setPreference(preference);
    if (preference !== 'system' || typeof matchMedia !== 'function') return;
    const media = matchMedia('(prefers-color-scheme: light)');
    const onChange = () => setPreference('system');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [preference]);

  return (
    <fieldset className={['theme-switch', className].filter(Boolean).join(' ')}>
      <legend>{fr.theme.label}</legend>
      {OPTIONS.map((option) => (
        <label key={option.value}>
          <input
            type="radio"
            name="theme"
            value={option.value}
            checked={preference === option.value}
            onChange={() => setPref(option.value)}
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
