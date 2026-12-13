import { sql } from 'drizzle-orm';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { Money } from '@compta/domain';
import type { Tx } from '../../db/withTenant.js';
import { AppError, notFound } from '../../errors.js';
import { recordAudit } from '../../audit.js';
import { missingDocuments } from '../documents/missing.js';
import { generalLedger, journalListing, trialBalance } from '../reports/queries.js';
import { generalLedgerCsv, journalCsv, trialBalanceCsv } from '../reports/csv.js';

/** A year of one small company is tens of MB; above this, the pack is refused. */
export const PACK_MAX_BYTES = 200 * 1024 * 1024;

const rows = async <T>(tx: Tx, query: ReturnType<typeof sql>) =>
  (await tx.execute(query)).rows as unknown as T[];

const EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'application/xml': 'xml',
};

/** "Papeterie du Lac" → "papeterie-du-lac": safe in every file system and zip tool. */
export const slug = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50) || 'document';

const printed = (amount: string) => Money.fromString(amount).toString().replace('.', ',');

interface DocRow {
  id: string;
  name: string;
  mime: string;
  content: Buffer;
  day: string;
  who: string | null;
  amount: string | null;
  linked: boolean;
}

/**
 * The year's file for the accountant, as a zip: every document (named date, partner, amount),
 * the trial balance, the general ledger per account and each journal as CSV, and a read-me
 * that lists what is still missing.
 */
export async function yearPack(
  tx: Tx,
  ids: { tenantId: string; userId: string },
  year: number,
  maxBytes = PACK_MAX_BYTES,
): Promise<{ fileName: string; zip: Uint8Array }> {
  const [fy] = await rows<{ from: string; to: string }>(
    tx,
    sql`select start_date::text as "from", end_date::text as "to"
        from fiscal_years where year = ${year}`,
  );
  if (!fy) throw notFound('Exercice');
  const [company] = await rows<{ name: string }>(tx, sql`select name from tenants limit 1`);

  const docs = await rows<DocRow>(
    tx,
    sql`
      select d.id, d.original_name as name, d.mime, d.content,
        coalesce(e.entry_date, b.date, d.created_at::date)::text as day,
        coalesce(
          (select p.name from entry_lines l join partners p on p.id = l.partner_id
            where l.entry_id = e.id and l.partner_id is not null limit 1),
          e.source_input->>'partnerName', e.label, b.label) as who,
        coalesce(
          (select sum(debit) from entry_lines where entry_id = e.id),
          -b.amount)::numeric(18,3)::text as amount,
        (d.entry_id is not null or d.bank_line_id is not null) as linked
      from documents d
      left join journal_entries e on e.id = d.entry_id
      left join bank_lines b on b.id = d.bank_line_id
      where d.discarded_at is null
        and d.kind not in ('rs_certificate', 'bank_statement')
        and coalesce(e.entry_date, b.date, d.created_at::date)
          between ${fy.from}::date and ${fy.to}::date
      order by day, d.created_at`,
  );

  const proofs = await rows<{
    name: string;
    mime: string;
    content: Buffer;
    kind: 'rs_certificate' | 'bank_statement';
    month: string;
  }>(
    tx,
    sql`
      select d.original_name as name, d.mime, d.content, d.kind::text as kind, d.month
      from documents d
      where d.discarded_at is null
        and d.kind in ('rs_certificate', 'bank_statement')
        and d.month between ${fy.from.slice(0, 7)} and ${fy.to.slice(0, 7)}
      order by d.month, d.kind, d.created_at`,
  );

  const size =
    docs.reduce((n, d) => n + d.content.length, 0) +
    proofs.reduce((n, d) => n + d.content.length, 0);
  if (size > maxBytes) {
    throw new AppError(
      413,
      'PACK_TOO_LARGE',
      'Le dossier de l’année est trop volumineux pour un seul fichier : demandez à votre comptable d’y accéder en ligne',
    );
  }

  const files: Zippable = {};
  const used = new Set<string>();
  const unique = (path: string) => {
    let candidate = path;
    for (let i = 2; used.has(candidate); i++) candidate = path.replace(/(\.\w+)$/, `-${i}$1`);
    used.add(candidate);
    return candidate;
  };
  for (const d of docs) {
    const ext = EXT[d.mime] ?? 'bin';
    const path = d.linked
      ? `documents/${d.day}_${slug(d.who ?? d.name)}${d.amount ? `_${printed(d.amount)}` : ''}.${ext}`
      : `documents/a-traiter/${d.day}_${slug(d.name.replace(/\.\w+$/, ''))}.${ext}`;
    files[unique(path)] = new Uint8Array(d.content);
  }

  // The month's proofs: certificates from customers and the bank statement, by month.
  const PROOF_NAME = { rs_certificate: 'certificat-retenue', bank_statement: 'releve-bancaire' };
  for (const d of proofs) {
    const ext = EXT[d.mime] ?? 'bin';
    const stem = slug(d.name.replace(/\.\w+$/, ''));
    files[unique(`justificatifs/${d.month}/${PROOF_NAME[d.kind]}_${stem}.${ext}`)] = new Uint8Array(
      d.content,
    );
  }

  const range = { from: fy.from, to: fy.to };
  const tb = await trialBalance(tx, range);
  files['balance-generale.csv'] = strToU8(trialBalanceCsv(tb));
  for (const row of tb.classes.flatMap((c) => c.rows)) {
    if (Money.fromString(row.debit).isZero() && Money.fromString(row.credit).isZero()) continue;
    const gl = await generalLedger(tx, row.accountId, range);
    if (gl) files[unique(`grand-livre/${row.code}.csv`)] = strToU8(generalLedgerCsv(gl));
  }
  const journals = await rows<{ id: string; code: string }>(
    tx,
    sql`select id, code from journals order by code`,
  );
  for (const j of journals) {
    const listing = await journalListing(tx, j.id, range);
    if (listing && listing.entries.length) {
      files[`journaux/${j.code}.csv`] = strToU8(journalCsv(listing));
    }
  }

  const missing = await missingDocuments(tx, range);
  const linked = docs.filter((d) => d.linked).length;
  const readme = [
    `Dossier ${year} de ${company?.name ?? ''}`,
    `Exercice du ${fy.from} au ${fy.to}, préparé le ${new Date().toISOString().slice(0, 10)}.`,
    '',
    `Documents : ${docs.length} (${linked} rattachés à une écriture ou un paiement, ${docs.length - linked} à traiter dans documents/a-traiter).`,
    'Chaque document est nommé date_tiers_montant TTC.',
    `Pièces des mois : ${proofs.length}, dans justificatifs/<mois> (certificats de retenue à la source reçus de vos clients et relevés bancaires).`,
    '',
    'États au format CSV (séparateur point-virgule, montants à la française) :',
    '- balance-generale.csv',
    '- grand-livre/<compte>.csv, un fichier par compte mouvementé',
    '- journaux/<journal>.csv, un fichier par journal',
    '',
    `Justificatifs manquants : ${missing.length}`,
    ...missing.map(
      (m) =>
        `- ${m.date} ${m.kind === 'entry' ? `achat ${m.entryNumber ?? ''}`.trim() : 'paiement bancaire'} : ${m.label}, ${printed(m.amount)} DT`,
    ),
    '',
  ].join('\r\n');
  files['lisez-moi.txt'] = strToU8(readme);

  await recordAudit(tx, {
    ...ids,
    action: 'pack.downloaded',
    targetType: 'fiscal_year',
    details: { year, documents: docs.length, proofs: proofs.length, missing: missing.length },
  });

  return {
    fileName: `${slug(company?.name ?? 'dossier')}_${year}.zip`,
    zip: zipSync(files, { level: 6 }),
  };
}
