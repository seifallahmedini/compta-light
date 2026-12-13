import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import type { DocumentView } from '@compta/domain';
import { ApiError } from '../../api/client';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { deleteDocument } from './queries';

const t = fr.owner.documents.remove;

/**
 * Deletes a document for good, after a dialog that says what goes with it. The server refuses
 * a document that justifies an entry or belongs to a closed month; its message is shown.
 */
export function DeleteDocumentButton({
  doc,
  onDeleted,
  short = false,
  className = 'button-danger-quiet',
}: {
  doc: Pick<DocumentView, 'id' | 'originalName'>;
  onDeleted: () => void;
  /** "Supprimer" instead of "Supprimer définitivement", for a line in a list. */
  short?: boolean;
  className?: string;
}) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteDocument(doc.id),
    onSuccess: () => {
      setAsking(false);
      toast(t.done, 'success');
      onDeleted();
    },
    onError: (e) => {
      setAsking(false);
      toast(e instanceof ApiError ? e.message : fr.errors.generic, 'error');
    },
  });
  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={short ? `${t.short} ${doc.originalName}` : undefined}
        disabled={remove.isPending}
        onClick={() => setAsking(true)}
      >
        {short ? t.short : t.button}
      </button>
      {asking && (
        <Modal title={t.title} text={t.text(doc.originalName)} onClose={() => setAsking(false)}>
          <div className="modal-actions">
            <button type="button" className="button-secondary" onClick={() => setAsking(false)}>
              {t.cancel}
            </button>
            <button
              type="button"
              className="button-danger-solid"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              {t.confirm}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
