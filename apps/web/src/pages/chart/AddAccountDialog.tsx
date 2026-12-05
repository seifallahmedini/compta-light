import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { validateChildCode, type Account } from '@compta/domain';
import { api, ApiError } from '../../api/client';
import { Alert } from '../../components/Alert';
import { Field } from '../../components/Field';
import { Icon } from '../../components/Icon';
import { fr } from '../../i18n/fr';
import { accountsQueryKey } from './queries';

/** Modal form to create a sub-account under `parent`. Escape or Cancel closes it. */
export function AddAccountDialog({
  parent,
  initialCode,
  initialLabel = '',
  onClose,
  onCreated,
}: {
  parent: Account;
  /** A proposed code (for example the next free one); the parent's code otherwise. */
  initialCode?: string;
  initialLabel?: string;
  onClose: () => void;
  onCreated: (account: Account) => void;
}) {
  const t = fr.chart;
  const titleId = useId();
  const queryClient = useQueryClient();
  const [code, setCode] = useState(initialCode ?? parent.code);
  const [label, setLabel] = useState(initialLabel);
  const [errors, setErrors] = useState<{ code?: string; label?: string }>({});
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const create = useMutation({
    mutationFn: (body: { parentId: string; code: string; label: string }) =>
      api<Account>('/accounts', { method: 'POST', body }),
    onSuccess: async (account) => {
      await queryClient.invalidateQueries({ queryKey: accountsQueryKey });
      onCreated(account);
    },
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const next: typeof errors = {};
    const codeError = validateChildCode(parent.code, code.trim());
    if (codeError) next.code = t.codeErrors[codeError];
    if (label.trim().length < 2) next.label = t.labelRequired;
    setErrors(next);
    if (!next.code && !next.label) {
      create.mutate({ parentId: parent.id, code: code.trim(), label: label.trim() });
    }
  };

  const serverError =
    create.error instanceof ApiError
      ? create.error.message
      : create.error
        ? fr.errors.generic
        : null;

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <div>
            <h2 id={titleId}>{t.dialogTitle}</h2>
            <p className="modal-sub">{t.dialogParent(parent.code, parent.label)}</p>
            {parent.role && <p className="modal-sub">{t.dialogTakesRole(t.roles[parent.role]!)}</p>}
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t.cancel}>
            <Icon name="x" size={18} />
          </button>
        </div>
        <form className="form" onSubmit={onSubmit} noValidate>
          {serverError && <Alert>{serverError}</Alert>}
          <Field
            label={t.dialogCode}
            hint={t.dialogCodeHint(parent.code)}
            inputMode="numeric"
            className="num"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            error={errors.code}
            autoFocus
          />
          <Field
            label={t.dialogLabel}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            error={errors.label}
          />
          <div className="modal-actions">
            <button type="button" className="button-secondary" onClick={onClose}>
              {t.cancel}
            </button>
            <button type="submit" className="button-primary" disabled={create.isPending}>
              {create.isPending && <span className="spinner" aria-hidden="true" />}
              {create.isPending ? t.dialogCreating : t.dialogCreate}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
