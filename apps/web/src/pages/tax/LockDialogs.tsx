import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../api/client';
import { Alert } from '../../components/Alert';
import { Icon } from '../../components/Icon';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { fiscalYearsQueryKey } from '../fiscal/queries';
import { lockPeriod, monthLabel, unlockPeriod } from './queries';

const t = fr.declaration;

function Modal({
  title,
  text,
  onClose,
  children,
}: {
  title: string;
  text: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            <p className="modal-sub">{text}</p>
          </div>
          <button type="button" className="icon-button" onClick={onClose} aria-label={t.close}>
            <Icon name="x" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** The API refusal, with links to what needs doing first. */
function LockError({ error }: { error: unknown }) {
  if (!(error instanceof ApiError)) return <Alert>{fr.errors.generic}</Alert>;
  const { code, details } = error.problem as { code?: string; details?: { months?: string[] } };
  if (code === 'DRAFTS_IN_PERIOD') {
    return (
      <Alert>
        {error.message} <Link to="/ecritures?statut=brouillon">{t.seeDrafts}</Link>
      </Alert>
    );
  }
  if (code === 'EARLIER_PERIOD_OPEN' && details?.months) {
    return (
      <Alert>
        {t.earlierOpen}{' '}
        {details.months.map((m, i) => (
          <span key={m}>
            {i > 0 && ', '}
            <Link to={`/declaration?mois=${m}`}>{monthLabel(m)}</Link>
          </span>
        ))}
      </Alert>
    );
  }
  return <Alert>{error.message}</Alert>;
}

function useRefresh(month: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tax-summary'] }),
      queryClient.invalidateQueries({ queryKey: fiscalYearsQueryKey }),
      queryClient.invalidateQueries({ queryKey: ['tax-summary', month] }),
    ]);
}

export function LockDialog({
  month,
  periodId,
  onClose,
}: {
  month: string;
  periodId: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const refresh = useRefresh(month);
  const label = monthLabel(month);
  const lock = useMutation({
    mutationFn: () => lockPeriod(periodId),
    onSuccess: async () => {
      await refresh();
      toast(t.locked(label.charAt(0).toUpperCase() + label.slice(1)));
      onClose();
    },
  });
  return (
    <Modal title={t.lockTitle(label)} text={t.lockText} onClose={onClose}>
      <div className="form">
        {lock.error && <LockError error={lock.error} />}
        <div className="modal-actions">
          <button type="button" className="button-secondary" onClick={onClose}>
            {t.cancel}
          </button>
          <button
            type="button"
            className="button-primary"
            disabled={lock.isPending}
            onClick={() => lock.mutate()}
            autoFocus
          >
            {lock.isPending && <span className="spinner" aria-hidden="true" />}
            {lock.isPending ? t.locking : t.lockConfirm}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function UnlockDialog({
  month,
  periodId,
  onClose,
}: {
  month: string;
  periodId: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const refresh = useRefresh(month);
  const label = monthLabel(month);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const unlock = useMutation({
    mutationFn: () => unlockPeriod(periodId, reason.trim()),
    onSuccess: async () => {
      await refresh();
      toast(t.unlocked(label.charAt(0).toUpperCase() + label.slice(1)));
      onClose();
    },
  });
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 5) {
      setError(t.reasonRequired);
      return;
    }
    setError(undefined);
    unlock.mutate();
  };
  const reasonId = useId();
  return (
    <Modal title={t.unlockTitle(label)} text={t.unlockText} onClose={onClose}>
      <form className="form" onSubmit={onSubmit} noValidate>
        {unlock.error && <LockError error={unlock.error} />}
        <div className="field" data-invalid={error ? true : undefined}>
          <label htmlFor={reasonId}>{t.reason}</label>
          <textarea
            id={reasonId}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${reasonId}-hint`}
            autoFocus
          />
          <p id={`${reasonId}-hint`} className={error ? 'field-error' : 'field-hint'}>
            {error ?? t.reasonHint}
          </p>
        </div>
        <div className="modal-actions">
          <button type="button" className="button-secondary" onClick={onClose}>
            {t.cancel}
          </button>
          <button type="submit" className="button-primary" disabled={unlock.isPending}>
            {unlock.isPending && <span className="spinner" aria-hidden="true" />}
            {unlock.isPending ? t.unlocking : t.unlockConfirm}
          </button>
        </div>
      </form>
    </Modal>
  );
}
