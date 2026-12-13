import { eq, sql } from 'drizzle-orm';
import type { AiProvider, AiSettings } from '@compta/domain';
import { tenants, users } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import type { Db } from '../../db/client.js';
import { conflict } from '../../errors.js';
import { recordAudit } from '../../audit.js';

/**
 * The company's setting; `provider` (null: no reader configured) says whether and where the
 * server reads documents. The
 * person who turned it on is read through the system connection (users are not visible to the
 * tenant role), by the id stored on the company.
 */
export async function aiSettings(tx: Tx, db: Db, provider: AiProvider | null): Promise<AiSettings> {
  const available = provider !== null;
  const [row] = await tx
    .select({ at: tenants.aiReadingEnabledAt, by: tenants.aiReadingEnabledBy })
    .from(tenants);
  const at = row?.at ? new Date(row.at).toISOString() : null;
  let by: string | null = null;
  if (at && row?.by) {
    const [u] = await db
      .select({ name: sql<string>`coalesce(nullif(${users.fullName}, ''), ${users.email})` })
      .from(users)
      .where(eq(users.id, row.by));
    by = u?.name ?? null;
  }
  return {
    available,
    ...(provider ? { provider } : {}),
    enabled: available && at !== null,
    enabledAt: at,
    enabledBy: by,
  };
}

/** Turns automatic reading on or off for the company; both are recorded with who and when. */
export async function setAiReading(
  tx: Tx,
  db: Db,
  ids: { tenantId: string; userId: string },
  provider: AiProvider | null,
  enabled: boolean,
): Promise<AiSettings> {
  if (enabled && !provider) {
    throw conflict('AI_UNAVAILABLE', 'La lecture automatique n’est pas disponible sur ce serveur');
  }
  await tx
    .update(tenants)
    .set(
      enabled
        ? { aiReadingEnabledAt: new Date(), aiReadingEnabledBy: ids.userId }
        : { aiReadingEnabledAt: null, aiReadingEnabledBy: null },
    )
    .where(eq(tenants.id, ids.tenantId));
  await recordAudit(tx, {
    ...ids,
    action: enabled ? 'ai.reading_enabled' : 'ai.reading_disabled',
    targetType: 'company',
    details: {},
  });
  return aiSettings(tx, db, provider);
}

/** Whether the company has turned automatic reading on. */
export async function aiReadingEnabled(tx: Tx): Promise<boolean> {
  const [row] = await tx.select({ at: tenants.aiReadingEnabledAt }).from(tenants);
  return Boolean(row?.at);
}
