import { auditEvents } from './db/schema/index.js';
import type { Db } from './db/client.js';
import type { Tx } from './db/withTenant.js';

/** Stable action codes, shown in the history and filterable by family (`entry.*`, …). */
export type AuditAction =
  | 'entry.post'
  | 'entry.reverse'
  | 'entry.delete'
  | 'import.confirm'
  | 'import.discard'
  | 'period.lock'
  | 'period.unlock'
  | 'invitation.create'
  | 'invitation.revoke'
  | 'member.join'
  | 'member.remove'
  | 'firm.client_created'
  | 'firm.access_granted'
  | 'firm.access_revoked'
  | 'firm.client_ended'
  | 'fiscal_year.previous_is_set'
  | 'document.uploaded'
  | 'document.linked'
  | 'document.discarded'
  | 'document.deleted'
  | 'pack.downloaded'
  | 'ai.reading_enabled'
  | 'ai.reading_disabled'
  | 'document.ai_read'
  | 'certificate.confirmed'
  | 'certificate.removed'
  | 'month.closed'
  | 'settings.remote_declaration';

export interface AuditInput {
  tenantId: string;
  userId: string | null;
  action: AuditAction;
  targetType:
    | 'entry'
    | 'import'
    | 'period'
    | 'invitation'
    | 'member'
    | 'firm'
    | 'fiscal_year'
    | 'document'
    | 'company';
  targetId?: string | null;
  details?: Record<string, unknown>;
}

/**
 * Appends one event, in the caller's transaction so it is recorded exactly when the change is.
 * The table is insert-only for the app role (no UPDATE or DELETE).
 */
export async function recordAudit(tx: Tx | Db, e: AuditInput): Promise<void> {
  await tx.insert(auditEvents).values({
    tenantId: e.tenantId,
    userId: e.userId,
    action: e.action,
    targetType: e.targetType,
    targetId: e.targetId ?? null,
    details: e.details ?? {},
  });
}
