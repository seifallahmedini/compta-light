import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { GapCode, MonthDetail } from '@compta/domain';
import { ApiError } from '../../api/client';
import { Modal } from '../../components/Modal';
import { useToast } from '../../components/toast/Toasts';
import { fr } from '../../i18n/fr';
import { monthTitle } from './monthLabels';
import { closeMonth } from './queries';

const t = fr.owner.month.close;
const gapText = fr.owner.month.page.gaps;

/** Documents still to process, drafts, foreign invoices without a dinar amount: never skipped. */
const BLOCKERS: GapCode[] = ['INBOX', 'FOREIGN_WITHOUT_DINAR', 'DRAFTS'];

/** What closing does, what is still open, and the one way forward that fits. */
export function CloseMonthDialog({
  detail,
  onClose,
}: {
  detail: MonthDetail;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const blockers = detail.checklist.gaps.filter((g) => BLOCKERS.includes(g.code));
  const open = detail.checklist.gaps.filter((g) => !BLOCKERS.includes(g.code));
  const close = useMutation({
    mutationFn: () => closeMonth(detail.month, open.length > 0),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['owner'] });
      toast(t.done);
      onClose();
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : fr.errors.generic, 'error'),
  });
  const list = (items: { code: GapCode; count: number }[]) => (
    <ul className="close-gaps">
      {items.map((g) => (
        <li key={g.code}>{gapText[g.code](g.count)}</li>
      ))}
    </ul>
  );

  return (
    <Modal title={t.title(monthTitle(detail.month))} text={t.effect} onClose={onClose}>
      {blockers.length > 0 ? (
        <>
          <p className="close-heading">{t.blockers}</p>
          {list(blockers)}
        </>
      ) : (
        open.length > 0 && (
          <>
            <p className="close-heading">{t.gaps}</p>
            {list(open)}
            <p className="field-hint">{t.noted}</p>
          </>
        )
      )}
      <div className="doc-form-actions">
        {blockers.length === 0 && (
          <button
            type="button"
            className="button-primary"
            disabled={close.isPending}
            onClick={() => close.mutate()}
          >
            {close.isPending ? t.closing : open.length > 0 ? t.confirmAnyway : t.confirm}
          </button>
        )}
        <button type="button" className="button-secondary" onClick={onClose}>
          {t.back}
        </button>
      </div>
    </Modal>
  );
}
