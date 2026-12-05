import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import type { FiscalYear } from '@compta/domain';
import { api, ApiError } from '../../api/client';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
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
  const queryClient = useQueryClient();
  const [year, setYear] = useState(String(initialYear));
  const [error, setError] = useState<string>();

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
    <Modal title={t.dialogTitle} text={t.dialogText} onClose={onClose}>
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
    </Modal>
  );
}
