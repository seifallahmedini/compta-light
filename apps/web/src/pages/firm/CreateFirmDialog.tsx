import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../../api/client';
import { meQueryKey } from '../../auth/useMe';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { Modal } from '../../components/Modal';
import { fr } from '../../i18n/fr';

export function CreateFirmDialog({ onClose }: { onClose: () => void }) {
  const t = fr.firm;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const create = useMutation({
    mutationFn: (value: string) => api('/firms', { method: 'POST', body: { name: value } }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      onClose();
      navigate('/cabinet');
    },
  });
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim().length < 2) return setError(t.firmNameRequired);
    setError(undefined);
    create.mutate(name.trim());
  };
  const serverError =
    create.error instanceof ApiError
      ? create.error.message
      : create.error
        ? fr.errors.generic
        : null;
  return (
    <Modal title={t.createTitle} text={t.createText} onClose={onClose}>
      <form className="form" onSubmit={onSubmit} noValidate>
        {serverError && <Alert>{serverError}</Alert>}
        <Field
          label={t.firmName}
          placeholder={t.firmNamePlaceholder}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={error}
          autoFocus
        />
        <div className="modal-actions">
          <button type="button" className="button-secondary" onClick={onClose}>
            {t.cancel}
          </button>
          <button type="submit" className="button-primary" disabled={create.isPending}>
            {create.isPending && <span className="spinner" aria-hidden="true" />}
            {create.isPending ? t.creating : t.create}
          </button>
        </div>
      </form>
    </Modal>
  );
}
