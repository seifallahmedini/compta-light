import { eq, sql } from 'drizzle-orm';
import {
  documentMonth,
  matchCertificates,
  monthChecklist,
  monthlyDueDate,
  monthRange,
  daysBetween,
  type DocumentView,
  type MonthDetail,
  type MonthList,
} from '@compta/domain';
import { tenants } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { notFound } from '../../errors.js';
import { listDocuments, listProofs, withProposals } from '../documents/repo.js';
import { missingDocuments } from '../documents/missing.js';
import { ownerForecast } from '../owner/forecast.js';
import { monthTaxSummary } from '../tax/summary.js';
import { monthCertificates, monthRsSales } from './rs.js';

const rows = async <T>(tx: Tx, query: ReturnType<typeof sql>) =>
  (await tx.execute(query)).rows as unknown as T[];

export async function remoteDeclaration(tx: Tx): Promise<boolean | null> {
  const [row] = await tx.select({ v: tenants.remoteDeclaration }).from(tenants);
  return row?.v ?? null;
}

const dueDate = (month: string, remote: boolean | null, today: string) => {
  const due = monthlyDueDate(month, {
    remoteDeclaration: remote,
    carryWeekends: true,
    audited: false,
    hasEmployees: false,
  });
  return { ...due, daysLeft: daysBetween(today, due.dueDate) };
};

const proposalDate = (d: DocumentView) =>
  d.proposal?.date?.value ?? d.suggestions.date?.value ?? null;
const isSale = (d: DocumentView) =>
  d.kind === 'teif_sale' ||
  d.proposal?.kind === 'sale' ||
  d.suggestions.direction?.value === 'sale';

/** Everything the month page shows, gathered in the caller's tenant transaction. */
export async function monthDetail(tx: Tx, month: string, today: string): Promise<MonthDetail> {
  const { from, to } = monthRange(month);
  const taxes = await monthTaxSummary(tx, month);
  if (!taxes.period) throw notFound('Mois');

  const inbox = (await withProposals(tx, await listDocuments(tx, 'inbox'))).filter(
    (d) =>
      documentMonth({
        kind: d.kind,
        month: d.month,
        proposalDate: proposalDate(d),
        createdAt: d.createdAt,
      }) === month,
  );
  const proofs = await listProofs(tx, month);
  const certificates = proofs.filter((d) => d.kind === 'rs_certificate');
  const statements = proofs.filter((d) => d.kind === 'bank_statement');

  const [posted] = await rows<{ purchases: number; sales: number }>(
    tx,
    sql`
      select count(*) filter (where j.type = 'purchases')::int as purchases,
             count(*) filter (where j.type = 'sales')::int as sales
      from journal_entries e join journals j on j.id = e.journal_id
      where e.status = 'posted' and e.reverses_entry_id is null
        and not exists (select 1 from journal_entries r where r.reverses_entry_id = e.id)
        and e.entry_date between ${from}::date and ${to}::date`,
  );
  const withoutDocument = (await missingDocuments(tx, { from, to })).filter(
    (m) => m.kind === 'entry',
  );

  const sales = await monthRsSales(tx, month);
  const certs = await monthCertificates(tx, month);
  const matching = matchCertificates(sales, certs.records);
  const count = (s: string) => matching.lines.filter((l) => l.status === s).length;
  const saleById = new Map(sales.map((s) => [s.entryId, s]));

  const foreign = inbox.filter((d) => d.proposal?.currency);
  const checklist = monthChecklist({
    postedPurchases: posted?.purchases ?? 0,
    postedSales: posted?.sales ?? 0,
    inbox: {
      purchases: inbox.filter((d) => !isSale(d) && !d.proposal?.currency).length,
      sales: inbox.filter((d) => isSale(d) && !d.proposal?.currency).length,
      foreign: foreign.length,
    },
    drafts: taxes.draftCount,
    rs: {
      certified: count('certified'),
      missing: count('missing'),
      mismatch: count('mismatch'),
      ambiguous: count('ambiguous'),
      orphans: matching.orphans.length,
    },
    statements: statements.length,
    purchasesWithoutDocument: withoutDocument.length,
  });

  const closed = taxes.period.status === 'locked';
  const s = taxes.summary;
  const rsToPay = s.withholding.withheldTotal;
  const totalToPay = [s.tva.due, rsToPay, s.stampDuty]
    .map((v) => BigInt(v.replace('.', '')))
    .reduce((a, b) => a + b, 0n);
  const remote = await remoteDeclaration(tx);

  const estimate = await ownerForecast(tx, today < to ? today : to, true)
    .then((f): MonthDetail['estimate'] => {
      const next = f.instalments.find((i) => i.status !== 'paid') ?? null;
      return {
        tax: f.taxDue,
        applied: f.applied,
        rsSuffered: f.rsSuffered,
        nextInstalment: next ? { dueDate: next.dueDate, amount: next.amount } : null,
      };
    })
    .catch((): MonthDetail['estimate'] => null);

  const due = dueDate(month, remote, today);
  return {
    month,
    closed,
    periodId: taxes.period.id,
    checklist,
    inbox,
    certificates,
    statements,
    purchasesWithoutDocument: withoutDocument,
    figures: {
      tvaCollected: s.tva.collectedTotal,
      tvaDeductible: s.tva.deductibleTotal,
      previousCredit: s.tva.previousCredit,
      tvaDue: s.tva.due,
      newCredit: s.tva.newCredit,
      rsToPay,
      rsSuffered: s.withholding.sufferedTotal,
      stampDuty: s.stampDuty,
      totalToPay: `${totalToPay / 1000n}.${String(totalToPay % 1000n).padStart(3, '0')}`,
      provisional: !closed && !checklist.ready,
    },
    estimate,
    rs: {
      lines: matching.lines.map((l) => {
        const sale = saleById.get(l.entryId);
        return {
          ...l,
          partnerName: sale?.partnerName ?? '',
          date: sale?.date ?? '',
          label: sale?.label ?? '',
        };
      }),
      certificates: certs.list,
      orphanIds: matching.orphans.map((o) => o.id),
    },
    deadline: { dueDate: due.dueDate, assumed: due.assumed, daysLeft: due.daysLeft },
    remoteDeclaration: remote,
  };
}

/** The months from the first period up to the current one, newest first. */
export async function monthList(tx: Tx, today: string): Promise<MonthList> {
  const found = await rows<{ month: string }>(
    tx,
    sql`select to_char(start_date, 'YYYY-MM') as month from periods
        where start_date <= ${today}::date order by start_date desc`,
  );
  const remote = await remoteDeclaration(tx);
  const months = [];
  for (const { month } of found) {
    const d = await monthDetail(tx, month, today);
    months.push({
      month,
      closed: d.closed,
      ready: d.checklist.ready,
      gapCount: d.checklist.gaps.length,
      deadline: d.deadline,
    });
  }
  return { months, remoteDeclaration: remote };
}

export async function setRemoteDeclaration(
  tx: Tx,
  tenantId: string,
  value: boolean,
): Promise<void> {
  await tx.update(tenants).set({ remoteDeclaration: value }).where(eq(tenants.id, tenantId));
}
