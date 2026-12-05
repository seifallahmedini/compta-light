import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { normalizeMf } from '@compta/domain';
import { api, ApiError } from '../../api/client';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { fr } from '../../i18n/fr';
import { portfolioQueryKey, useOpenClient } from './queries';

/** Creates a client file, then opens it at the opening balances. */
export function NewClientDialog({ onClose }: { onClose: () => void }) {
  const t = fr.firm;
  const queryClient = useQueryClient();
  const open = useOpenClient();
  const [name, setName] = useState('');
  const [mf, setMf] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [errors, setErrors] = useState<{ name?: string; mf?: string; year?: string }>({});

  const create = useMutation({
    mutationFn: (body: { name: string; matriculeFiscal: string; fiscalYear: number }) =>
      api<{ tenantId: string }>('/firm/clients', { method: 'POST', body }),
    onSuccess: async ({ tenantId }) => {
      await queryClient.invalidateQueries({ queryKey: portfolioQueryKey });
      open.mutate({ tenantId, path: '/ouverture' });
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const value = Number(year);
    const next = {
      name: name.trim().length < 2 ? t.clientNameRequired : undefined,
      mf: normalizeMf(mf) ? undefined : t.clientMfInvalid,
      year:
        /^\d{4}$/.test(year.trim()) && value >= 2000 && value <= 2100
          ? undefined
          : t.clientYearInvalid,
    };
    setErrors(next);
    if (next.name || next.mf || next.year) return;
    create.mutate({ name: name.trim(), matriculeFiscal: mf.trim(), fiscalYear: value });
  };

  const busy = create.isPending || open.isPending;
  const failure = create.error ?? open.error;
  const serverError =
    failure instanceof ApiError ? failure.message : failure ? fr.errors.generic : null;

  return (
    <Modal title={t.newClient} text={t.newClientText} onClose={onClose}>
      <form className="form" onSubmit={onSubmit} noValidate>
        {serverError && <Alert>{serverError}</Alert>}
        <Field
          label={t.clientName}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
          autoFocus
        />
        <Field
          label={t.clientMf}
          hint={t.clientMfHint}
          className="num"
          value={mf}
          onChange={(e) => setMf(e.target.value)}
          error={errors.mf}
        />
        <Field
          label={t.clientYear}
          inputMode="numeric"
          className="num"
          value={year}
          onChange={(e) => setYear(e.target.value)}
          error={errors.year}
        />
        <div className="modal-actions">
          <button type="button" className="button-secondary" onClick={onClose}>
            {t.cancel}
          </button>
          <button type="submit" className="button-primary" disabled={busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? t.creatingClient : t.createClient}
          </button>
        </div>
      </form>
    </Modal>
  );
}
