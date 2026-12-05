import { formatMf, type Me } from '@compta/domain';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, ApiError } from '../api/client';
import { meQueryKey } from '../auth/useMe';
import { Alert } from '../components/Alert';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { useToast } from '../components/toast/Toasts';
import { fr } from '../i18n/fr';

const t = fr.firm;

/**
 * Inside a client file, firm staff always see which company they are working in (so nothing is
 * entered in the wrong file), with the way back to the portfolio and the admin's actions.
 */
export function CompanyBanner({ me }: { me: Me }) {
  const [ending, setEnding] = useState(false);
  const tenant = me.tenant!;
  const mf = /^\d{7}[A-Z]{3}\d{3}$/.test(tenant.matriculeFiscal)
    ? formatMf(tenant.matriculeFiscal)
    : tenant.matriculeFiscal;
  const isAdmin = me.firm?.role === 'admin';
  return (
    <section className="company-banner" aria-label={t.banner}>
      <span className="company-banner-icon" aria-hidden="true">
        <Icon name="building" size={16} />
      </span>
      <p className="company-banner-text">
        <span className="company-banner-kind">{t.bannerKind}</span>
        <strong>{tenant.name}</strong>
        <span className="company-banner-mf num">
          {fr.nav.matricule} {mf}
        </span>
      </p>
      <div className="company-banner-actions">
        {isAdmin && (
          <>
            <Link className="link-button" to="/membres">
              {t.inviteOwner}
            </Link>
            <button type="button" className="link-button" onClick={() => setEnding(true)}>
              {t.endLink}
            </button>
          </>
        )}
        <Link className="button-secondary button-small" to="/cabinet">
          <Icon name="arrowLeft" size={16} />
          {t.portfolio}
        </Link>
      </div>
      {ending && (
        <EndDialog name={tenant.name} tenantId={tenant.id} onClose={() => setEnding(false)} />
      )}
    </section>
  );
}

function EndDialog({
  name,
  tenantId,
  onClose,
}: {
  name: string;
  tenantId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const end = useMutation({
    mutationFn: () => api(`/firm/clients/${tenantId}/end`, { method: 'POST' }),
    onSuccess: async () => {
      // This session now holds the firm only: drop everything cached for the company.
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== meQueryKey[0] });
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
      toast(t.ended(name));
      navigate('/cabinet', { replace: true });
    },
  });
  return (
    <Modal title={t.endTitle(name)} text={t.endText} onClose={onClose}>
      {end.error && (
        <Alert>{end.error instanceof ApiError ? end.error.message : fr.errors.generic}</Alert>
      )}
      <div className="modal-actions">
        <button type="button" className="button-secondary" onClick={onClose}>
          {t.cancel}
        </button>
        <button
          type="button"
          className="button-danger-solid"
          disabled={end.isPending}
          onClick={() => end.mutate()}
          autoFocus
        >
          {end.isPending && <span className="spinner" aria-hidden="true" />}
          {t.endLink}
        </button>
      </div>
    </Modal>
  );
}
