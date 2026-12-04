import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SystemAccountRoleSchema,
  validateAccountCode,
  type SystemAccountRole,
} from '@compta/domain';
import type { Tx } from '../db/withTenant.js';
import { accounts, systemAccounts } from '../db/schema/index.js';
import { parseCsv } from './csv.js';

/**
 * The NC 01 chart seeded for every new company. Still the draft pending accountant review
 * (see src/seed/README.md); switch to sce-chart.csv once validated.
 */
export const CHART_FILE = 'sce-chart.draft.csv';

export interface ChartRow {
  code: string;
  label: string;
  parentCode: string | null;
  isPostable: boolean;
  role: SystemAccountRole | null;
}

let cache: ChartRow[] | undefined;

export function loadChart(): ChartRow[] {
  if (cache) return cache;
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), CHART_FILE);
  const [header, ...lines] = parseCsv(readFileSync(file, 'utf8'));
  const col = (name: string) => {
    const i = header!.indexOf(name);
    if (i < 0) throw new Error(`Chart CSV is missing column ${name}`);
    return i;
  };
  const [cCode, cLabel, cParent, cPostable, cRole] = [
    col('Compte'),
    col('Libellé'),
    col('Compte parent'),
    col('Imputable'),
    col('Rôle dans l’application'),
  ];
  const rows = lines.map((l): ChartRow => {
    const code = l[cCode]!;
    const error = validateAccountCode(code);
    if (error) throw new Error(`Invalid account code in chart: ${code} (${error})`);
    const role = l[cRole] ? SystemAccountRoleSchema.parse(l[cRole]) : null;
    return {
      code,
      label: l[cLabel]!,
      parentCode: l[cParent] || null,
      isPostable: l[cPostable] === 'Oui',
      role,
    };
  });
  cache = rows;
  return rows;
}

/** Inserts the chart and the system-account mapping for a new company, inside the caller's transaction. */
export async function seedTenantChart(tx: Tx, tenantId: string): Promise<void> {
  const chart = loadChart();
  const ids = new Map(chart.map((r) => [r.code, randomUUID()]));
  const values = chart.map((r) => ({
    id: ids.get(r.code)!,
    tenantId,
    code: r.code,
    label: r.label,
    parentId: r.parentCode ? (ids.get(r.parentCode) ?? null) : null,
    isPostable: r.isPostable,
  }));
  // Parents come before children in the file, so one ordered insert satisfies the self-reference.
  for (let i = 0; i < values.length; i += 500) {
    await tx.insert(accounts).values(values.slice(i, i + 500));
  }
  const roles = chart.filter((r) => r.role);
  await tx
    .insert(systemAccounts)
    .values(roles.map((r) => ({ tenantId, role: r.role!, accountId: ids.get(r.code)! })));
}
