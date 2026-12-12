import { sql } from 'drizzle-orm';
import type { MissingDocument } from '@compta/domain';
import type { Tx } from '../../db/withTenant.js';

/**
 * What still lacks a document in a period: posted purchases (journal AC, neither reversed nor a
 * reversal) and bank payments not ignored. A bank payment is justified by a document on the
 * line, on its bank entry, or on an entry lettered with that bank entry (the invoice it paid).
 */
export async function missingDocuments(
  tx: Tx,
  range: { from: string; to: string },
): Promise<MissingDocument[]> {
  const result = await tx.execute(sql`
    with docs as (
      select entry_id, bank_line_id from documents where discarded_at is null
    ), justified as (
      select entry_id as id from docs where entry_id is not null
    ), lettered as (
      select distinct l2.entry_id as id
      from lettering_lines ll1
      join entry_lines l1 on l1.id = ll1.entry_line_id
      join lettering_lines ll2 on ll2.lettering_id = ll1.lettering_id
      join entry_lines l2 on l2.id = ll2.entry_line_id
      where l1.entry_id in (select id from justified)
    )
    select 'entry' as kind, e.id, e.entry_date::text as date, e.label, e.number as "entryNumber",
      (select coalesce(sum(debit), 0) from entry_lines where entry_id = e.id)::numeric(18,3)::text
        as amount
    from journal_entries e
    join journals j on j.id = e.journal_id and j.code = 'AC'
    where e.status = 'posted'
      and e.reverses_entry_id is null
      and not exists (select 1 from journal_entries r where r.reverses_entry_id = e.id)
      and e.entry_date between ${range.from}::date and ${range.to}::date
      and e.id not in (select id from justified)
    union all
    select 'bank_line', b.id, b.date::text, b.label, null,
      (-coalesce(b.amount_tnd, b.amount))::numeric(18,3)::text
    from bank_lines b
    where b.amount < 0
      and b.status <> 'ignored'
      and b.date between ${range.from}::date and ${range.to}::date
      and b.id not in (select bank_line_id from docs where bank_line_id is not null)
      and (b.entry_id is null
        or (b.entry_id not in (select id from justified)
          and b.entry_id not in (select id from lettered)))
    order by date desc, label
  `);
  return result.rows as unknown as MissingDocument[];
}

/** The fiscal year covering `date`, or that calendar year when none does. */
export async function yearRange(tx: Tx, date: string) {
  const [row] = (
    await tx.execute(sql`select start_date::text as "from", end_date::text as "to"
      from fiscal_years where ${date}::date between start_date and end_date limit 1`)
  ).rows as { from: string; to: string }[];
  return row ?? { from: `${date.slice(0, 4)}-01-01`, to: `${date.slice(0, 4)}-12-31` };
}
