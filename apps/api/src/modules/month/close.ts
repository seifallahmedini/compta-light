import type { GapCode } from '@compta/domain';
import type { Tx } from '../../db/withTenant.js';
import { conflict } from '../../errors.js';
import { recordAudit } from '../../audit.js';
import { lockPeriod } from '../periods/lock.js';
import { monthDetail } from './detail.js';

/** Gaps that make the month wrong, not just incomplete: they cannot be accepted. */
const BLOCKING: GapCode[] = ['INBOX', 'FOREIGN_WITHOUT_DINAR'];

/**
 * Closes a month through the period lock. Drafts are refused by the lock itself. Documents still
 * to process or without a dinar amount always block; the other gaps (no certificate, no
 * statement, a purchase without its document) are listed and only pass with `acceptGaps`,
 * in which case they are written into the audit event.
 */
export async function closeMonth(
  tx: Tx,
  ids: { tenantId: string; userId: string },
  month: string,
  today: string,
  acceptGaps: boolean,
) {
  const d = await monthDetail(tx, month, today);
  if (d.closed) throw conflict('PERIOD_ALREADY_LOCKED', 'Ce mois est déjà clôturé');
  const gaps = d.checklist.gaps.filter((g) => g.code !== 'DRAFTS');
  const blocking = gaps.filter((g) => BLOCKING.includes(g.code));
  if (blocking.length) {
    throw conflict('MONTH_HAS_BLOCKERS', 'Des documents du mois ne sont pas traités', {
      gaps: blocking,
    });
  }
  const open = gaps.filter((g) => !BLOCKING.includes(g.code));
  if (open.length && !acceptGaps) {
    throw conflict('MONTH_NOT_COMPLETE', 'Le mois n’est pas complet', { gaps: open });
  }
  const summary = await lockPeriod(tx, ids, d.periodId!);
  await recordAudit(tx, {
    ...ids,
    action: 'month.closed',
    targetType: 'period',
    targetId: d.periodId,
    details: { month, accepted: open },
  });
  return summary;
}
