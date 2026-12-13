import { eq } from 'drizzle-orm';
import {
  Money,
  normalizeMf,
  validateMf,
  type CertificateProposal,
  type ConfirmCertificateInput,
  type RsCertificate,
} from '@compta/domain';
import { documents, partners, rsCertificates } from '../../db/schema/index.js';
import type { Tx } from '../../db/withTenant.js';
import { AppError, conflict } from '../../errors.js';
import { recordAudit } from '../../audit.js';
import { monthCertificates, monthRsSales } from '../month/rs.js';
import { monthIsOpen, getDocument } from './repo.js';
import { matchPartner } from './proposal.js';

type Ids = { tenantId: string; userId: string };

const TOLERANCE = Money.fromString('0.001');

async function certificateDocument(tx: Tx, id: string) {
  const doc = await getDocument(tx, id);
  if (doc.kind !== 'rs_certificate') {
    throw conflict('DOCUMENT_NOT_A_CERTIFICATE', 'Ce document n’est pas un certificat de retenue');
  }
  return doc;
}

/**
 * What the sheet needs to confirm a certificate: what was read, the customer we already know for
 * that payer, and the month's sales with a retenue (the owner picks one; nothing is linked here).
 */
export async function certificateProposal(tx: Tx, id: string): Promise<CertificateProposal> {
  const doc = await certificateDocument(tx, id);
  const reading = doc.suggestions.certificate ?? {};
  const month = doc.month ?? (doc.createdAt as string).slice(0, 7);
  const all = await tx.select().from(partners);
  const found = matchPartner(all, reading.payerMf?.value, reading.payerName?.value);
  const sales = await monthRsSales(tx, month);
  // A known payer: only its sales. An unknown one: every sale of the month, the owner picks.
  const candidates = sales
    .filter((s) => !found || s.partnerId === found.id)
    .map((s) => ({
      entryId: s.entryId,
      partnerId: s.partnerId,
      partnerName: s.partnerName,
      date: s.date,
      label: s.label ?? '',
      amount: s.amount,
    }));
  const same = reading.amount
    ? candidates.filter((c) =>
        Money.fromString(c.amount).equals(Money.fromString(reading.amount!.value)),
      )
    : [];
  return {
    reading,
    month,
    payer: found ? { partnerId: found.id, name: found.name } : null,
    candidates,
    suggestedEntryId: same.length === 1 ? same[0]!.entryId : null,
  };
}

/** Finds the paying customer by id, matricule or name; creates a client when it is new. */
async function resolvePayer(tx: Tx, tenantId: string, input: ConfirmCertificateInput) {
  if (input.payerPartnerId) {
    const [p] = await tx.select().from(partners).where(eq(partners.id, input.payerPartnerId));
    if (!p) throw new AppError(404, 'PARTNER_NOT_FOUND', 'Client introuvable');
    return p.id;
  }
  const all = await tx.select().from(partners);
  const found = matchPartner(all, input.payerMf, input.payerName);
  if (found) {
    if (found.kind === 'supplier') {
      await tx.update(partners).set({ kind: 'both' }).where(eq(partners.id, found.id));
    }
    return found.id;
  }
  const mf = input.payerMf && !validateMf(input.payerMf) ? normalizeMf(input.payerMf) : null;
  const [created] = await tx
    .insert(partners)
    .values({ tenantId, kind: 'client', name: input.payerName.trim(), matriculeFiscal: mf })
    .returning({ id: partners.id });
  return created!.id;
}

/**
 * Confirms a certificate: stores what the owner checked. It is evidence, not an entry: nothing is
 * booked, the retenue is already on the sale. The amount must equal base × rate (one millime of
 * rounding); the sale, if given, must be a posted sale of this company with a retenue booked.
 */
export async function confirmCertificate(
  tx: Tx,
  ids: Ids,
  id: string,
  input: ConfirmCertificateInput,
): Promise<RsCertificate> {
  const doc = await certificateDocument(tx, id);
  const [existing] = await tx
    .select({ id: rsCertificates.id })
    .from(rsCertificates)
    .where(eq(rsCertificates.documentId, id));
  if (existing) {
    throw conflict('CERTIFICATE_ALREADY_CONFIRMED', 'Ce certificat est déjà enregistré');
  }
  const base = Money.fromString(input.base);
  const amount = Money.fromString(input.amount);
  if (base.percentOf(input.rateBp).sub(amount).abs().compare(TOLERANCE) === 1) {
    throw new AppError(
      400,
      'CERTIFICATE_AMOUNT_MISMATCH',
      'Le montant retenu ne correspond pas à la base multipliée par le taux',
    );
  }
  if (!(await monthIsOpen(tx, input.month))) {
    throw new AppError(409, 'MONTH_NOT_OPEN', 'Aucun exercice ouvert ne couvre ce mois');
  }
  if (input.entryId) {
    const sales = await monthRsSales(tx, input.month);
    if (!sales.some((s) => s.entryId === input.entryId)) {
      throw conflict(
        'ENTRY_NOT_RS_SALE',
        'Cette écriture n’est pas une vente du mois avec une retenue à la source',
      );
    }
  }
  const partnerId = await resolvePayer(tx, ids.tenantId, input);
  const mf = input.payerMf ? normalizeMf(input.payerMf) : null;
  const [row] = await tx
    .insert(rsCertificates)
    .values({
      tenantId: ids.tenantId,
      documentId: id,
      partnerId,
      payerName: input.payerName.trim(),
      payerMf: mf,
      month: input.month,
      certificateDate: input.date ?? null,
      reference: input.reference?.trim() || null,
      base: base.toString(),
      rateBp: input.rateBp,
      amount: amount.toString(),
      entryId: input.entryId ?? null,
      confirmedBy: ids.userId,
    })
    .returning();
  // The document follows the month the owner chose.
  if (doc.month !== input.month) {
    await tx.update(documents).set({ month: input.month }).where(eq(documents.id, id));
  }
  await recordAudit(tx, {
    ...ids,
    action: 'certificate.confirmed',
    targetType: 'document',
    targetId: id,
    details: {
      payer: input.payerName.trim(),
      month: input.month,
      amount: amount.toString(),
      ...(input.entryId ? { entryId: input.entryId } : {}),
    },
  });
  const r = row!;
  return {
    id: r.id,
    documentId: r.documentId,
    partnerId: r.partnerId,
    payerName: r.payerName,
    payerMf: r.payerMf,
    month: r.month,
    date: r.certificateDate,
    reference: r.reference,
    base: Money.fromString(r.base).toString(),
    rateBp: r.rateBp,
    amount: Money.fromString(r.amount).toString(),
    entryId: r.entryId,
  };
}

/** Takes back a confirmed certificate (when its document is discarded). */
export async function removeCertificate(tx: Tx, ids: Ids, documentId: string) {
  const removed = await tx
    .delete(rsCertificates)
    .where(eq(rsCertificates.documentId, documentId))
    .returning({ month: rsCertificates.month, amount: rsCertificates.amount });
  if (removed[0]) {
    await recordAudit(tx, {
      ...ids,
      action: 'certificate.removed',
      targetType: 'document',
      targetId: documentId,
      details: { month: removed[0].month, amount: Money.fromString(removed[0].amount).toString() },
    });
  }
}

export { monthCertificates };
