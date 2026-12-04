import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { FiscalYear } from '@compta/domain';
import { api, ApiError } from '../../api/client';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { fiscalYearsQueryKey } from './queries';

export function OpenYearDialog({
  initialYear,
  onClose,
  onOpened,
}: {
  initialYear: number;
  onClose: () => void;
  onOpened: (year: FiscalYear) => void;
}) {
  const t = fr.fiscal;
  const titleId = useId();
  const queryClient = useQueryClient();
  const [year, setYear] = useState(String(initialYear));
  const [error, setError] = useState<string>();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const openYear = useMutation({
    mutationFn: (value: number) =>
      api<FiscalYear>('/fiscal-years', { method: 'POST', body: { year: value } }),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: fiscalYearsQueryKey });
      onOpened(created);
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const value = Number(year);
    if (!/^\d{4}$/.test(year.trim()) || value < 2000 || value > 2100) {
      setError(t.yearInvalid);
      return;
    }
    setError(undefined);
    openYear.mutate(value);
  };

  const serverError =
    openYear.error instanceof ApiError
      ? openYear.error.message
      : openYear.error
        ? fr.errors.generic
        : null;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <div>
            <h2 id={titleId}>{t.dialogTitle}</h2>
            <p className="modal-sub">{t.dialogText}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t.cancel}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <form className="form" onSubmit={onSubmit} noValidate>
          {serverError && <Alert>{serverError}</Alert>}
          <Field
            label={t.year}
            inputMode="numeric"
            className="num"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            error={error}
            autoFocus
          />
          <div className="modal-actions">
            <button type="button" className="button-secondary" onClick={onClose}>
              {t.cancel}
            </button>
            <button type="submit" className="button-primary" disabled={openYear.isPending}>
              {openYear.isPending && <span className="spinner" aria-hidden="true" />}
              {openYear.isPending ? t.opening : t.open(Number(year) || initialYear)}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
