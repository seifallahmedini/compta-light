import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../api/client';
import { useMe } from '../../auth/useMe';
import { Icon } from '../../components/Icon';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { aiSettingsQueryKey, fetchAiSettings, saveAiSettings } from './queries';

const t = fr.owner.documents.ai;

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * One line on the Documents page about automatic reading. The owner turns it on through a
 * dialog that says what is sent, where and what happens to it; the accountant sees the state.
 * Hidden when the server has no AI configured.
 */
export function AiReadingSetting() {
  const me = useMe().data;
  const toast = useToast();
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: aiSettingsQueryKey, queryFn: fetchAiSettings });
  const [asking, setAsking] = useState(false);
  const save = useMutation({
    mutationFn: saveAiSettings,
    onSuccess: (data) => {
      queryClient.setQueryData(aiSettingsQueryKey, data);
      toast(data.enabled ? t.enabled : t.disabled);
      setAsking(false);
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : fr.errors.generic, 'error'),
  });
  const s = settings.data;
  if (!s?.available) return null;
  const owner = me?.role === 'owner';
  // The consent names who actually reads the documents.
  const where = s.provider === 'azure-openai' ? t.azure : t;

  return (
    <div className="ai-setting" data-on={s.enabled || undefined}>
      <Icon name={s.enabled ? 'check' : 'camera'} size={16} />
      <span>
        {s.enabled
          ? t.on(s.enabledBy ?? '', s.enabledAt ? longDate(s.enabledAt) : '')
          : owner
            ? t.off
            : t.offAccountant}
      </span>
      {owner &&
        (s.enabled ? (
          <button
            type="button"
            className="link-button"
            disabled={save.isPending}
            onClick={() => save.mutate(false)}
          >
            {t.disable}
          </button>
        ) : (
          <button type="button" className="link-button" onClick={() => setAsking(true)}>
            {t.enable}
          </button>
        ))}
      {asking && (
        <Modal title={t.dialogTitle} text={where.dialogText} onClose={() => setAsking(false)}>
          <ul className="ai-consent">
            <li>{t.what}</li>
            <li>{t.neverRead}</li>
            <li>{where.where}</li>
            <li>{where.kept}</li>
            <li>{t.logged}</li>
            <li>{t.stop}</li>
          </ul>
          <div className="modal-actions">
            <button type="button" className="button-secondary" onClick={() => setAsking(false)}>
              {t.cancel}
            </button>
            <button
              type="button"
              className="button-primary"
              disabled={save.isPending}
              onClick={() => save.mutate(true)}
            >
              {t.confirm}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
