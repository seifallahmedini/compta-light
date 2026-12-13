import { sql } from 'drizzle-orm';
import type { CertificateRecord, RsCertificate, RsSale } from '@compta/domain';
import type { Tx } from '../../db/withTenant.js';

const rows = async <T>(tx: Tx, query: ReturnType<typeof sql>) =>
  (await tx.execute(query)).rows as unknown as T[];

/**
 * The retenue à la source booked on the month's sales: one row per posted sale entry with a debit
 * on the RS receivable account, the customer taken from the entry's lines. A sale that has been
 * reversed, and the reversal itself, are left out.
 */
export async function monthRsSales(tx: Tx, month: string): Promise<RsSale[]> {
  const found = await rows<{
    entryId: string;
    partnerId: string | null;
    partnerMf: string | null;
    partnerName: string | null;
    date: string;
    label: string;
    amount: string;
  }>(
    tx,
    sql`
      select e.id as "entryId", e.entry_date::text as date, e.label,
        sum(l.debit - l.credit)::numeric(18,3)::text as amount,
        p.id as "partnerId", p.matricule_fiscal as "partnerMf", p.name as "partnerName"
      from journal_entries e
      join entry_lines l on l.entry_id = e.id
        and l.account_id in (select account_id from system_accounts where role = 'RS_RECEIVABLE')
      left join lateral (
        select p.* from entry_lines pl join partners p on p.id = pl.partner_id
        where pl.entry_id = e.id order by pl.position limit 1
      ) p on true
      where e.status = 'posted'
        and to_char(e.entry_date, 'YYYY-MM') = ${month}
        and e.reverses_entry_id is null
        and not exists (
          select 1 from journal_entries r where r.reverses_entry_id = e.id and r.status = 'posted')
      group by e.id, p.id, p.matricule_fiscal, p.name
      having sum(l.debit - l.credit) > 0
      order by e.entry_date, e.number`,
  );
  return found.map((r) => ({
    entryId: r.entryId,
    partnerId: r.partnerId,
    partnerMf: r.partnerMf,
    partnerName: r.partnerName ?? r.label,
    date: r.date,
    amount: r.amount,
    label: r.label,
  }));
}

/** The confirmed certificates of a month, as rows and as records for the matching. */
export async function monthCertificates(
  tx: Tx,
  month: string,
): Promise<{ list: RsCertificate[]; records: CertificateRecord[] }> {
  const found = await rows<{
    id: string;
    documentId: string;
    partnerId: string | null;
    payerName: string;
    payerMf: string | null;
    month: string;
    date: string | null;
    reference: string | null;
    base: string;
    rateBp: number;
    amount: string;
    entryId: string | null;
  }>(
    tx,
    sql`
      select id, document_id as "documentId", partner_id as "partnerId", payer_name as "payerName",
        payer_mf as "payerMf", month, certificate_date as date, reference,
        base::text as base, rate_bp as "rateBp", amount::text as amount, entry_id as "entryId"
      from rs_certificates where month = ${month} order by confirmed_at`,
  );
  return {
    list: found.map((c) => ({ ...c })),
    records: found.map((c) => ({
      id: c.id,
      partnerId: c.partnerId,
      payerMf: c.payerMf,
      payerName: c.payerName,
      amount: c.amount,
      entryId: c.entryId,
    })),
  };
}
