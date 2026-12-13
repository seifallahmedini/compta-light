import { normalizeMf } from '../matriculeFiscal.js';
import { Money } from '../money.js';

/** The retenue à la source booked on a posted sale (what the customer withheld, per the books). */
export interface RsSale {
  entryId: string;
  partnerId: string | null;
  partnerMf?: string | null;
  partnerName: string;
  date: string;
  label?: string;
  /** Amount withheld, TND. */
  amount: string;
}

/** A confirmed certificate received from a customer. */
export interface CertificateRecord {
  id: string;
  partnerId: string | null;
  payerMf?: string | null;
  payerName: string;
  amount: string;
  /** The sale the owner linked it to, if any. */
  entryId: string | null;
}

export type RsMatchStatus = 'certified' | 'missing' | 'mismatch' | 'ambiguous';

export interface RsMatchLine {
  entryId: string;
  status: RsMatchStatus;
  bookedAmount: string;
  certifiedAmount?: string;
  certificateIds: string[];
  /** For `ambiguous`: the equal sales the certificate could belong to. */
  candidateEntryIds?: string[];
}

export interface RsMatching {
  lines: RsMatchLine[];
  /** Certificates that match no sale of the month. */
  orphans: CertificateRecord[];
}

const keyOf = (x: { partnerId: string | null; mf?: string | null; name: string }) => {
  if (x.partnerId) return `id:${x.partnerId}`;
  const mf = x.mf ? normalizeMf(x.mf) : null;
  return mf ? `mf:${mf}` : `name:${x.name.trim().toLowerCase()}`;
};
const sameAmount = (a: string, b: string) => Money.fromString(a).equals(Money.fromString(b));

/**
 * Compares, customer by customer, the retenue booked on the month's sales with the certificates
 * received. Never decides between equal candidates: the owner links a certificate to a sale.
 * Order of work: certificates already linked to a sale; then exact amounts; then one leftover
 * sale against one leftover certificate (a mismatch); anything else is ambiguous or missing.
 */
export function matchCertificates(sales: RsSale[], certificates: CertificateRecord[]): RsMatching {
  const lines = new Map<string, RsMatchLine>();
  const used = new Set<string>();
  const salesById = new Map(sales.map((s) => [s.entryId, s]));

  // 1. Certificates the owner linked to a sale.
  const linked = new Map<string, CertificateRecord[]>();
  for (const c of certificates) {
    if (c.entryId && salesById.has(c.entryId)) {
      linked.set(c.entryId, [...(linked.get(c.entryId) ?? []), c]);
      used.add(c.id);
    }
  }
  for (const [entryId, certs] of linked) {
    const sale = salesById.get(entryId)!;
    const total = Money.sum(certs.map((c) => Money.fromString(c.amount))).toString();
    lines.set(entryId, {
      entryId,
      bookedAmount: sale.amount,
      certifiedAmount: total,
      status: sameAmount(sale.amount, total) ? 'certified' : 'mismatch',
      certificateIds: certs.map((c) => c.id),
    });
  }

  // 2. The rest, customer by customer.
  const open = sales.filter((s) => !lines.has(s.entryId));
  const free = certificates.filter((c) => !used.has(c.id) && !c.entryId);
  const customers = new Set([
    ...open.map((s) => keyOf({ ...s, mf: s.partnerMf, name: s.partnerName })),
  ]);
  for (const key of customers) {
    const mine = open.filter((s) => keyOf({ ...s, mf: s.partnerMf, name: s.partnerName }) === key);
    const certs = free.filter(
      (c) => !used.has(c.id) && keyOf({ ...c, mf: c.payerMf, name: c.payerName }) === key,
    );
    const leftSales: RsSale[] = [];
    const amounts = [...new Set(mine.map((s) => Money.fromString(s.amount).toString()))];
    for (const amount of amounts) {
      const n = mine.filter((s) => sameAmount(s.amount, amount));
      const m = certs.filter((c) => !used.has(c.id) && sameAmount(c.amount, amount));
      if (m.length >= n.length) {
        n.forEach((s, i) => {
          used.add(m[i]!.id);
          lines.set(s.entryId, {
            entryId: s.entryId,
            status: 'certified',
            bookedAmount: s.amount,
            certifiedAmount: m[i]!.amount,
            certificateIds: [m[i]!.id],
          });
        });
      } else if (m.length > 0) {
        for (const s of n) {
          lines.set(s.entryId, {
            entryId: s.entryId,
            status: 'ambiguous',
            bookedAmount: s.amount,
            certificateIds: [],
            candidateEntryIds: n.map((x) => x.entryId),
          });
        }
        m.forEach((c) => used.add(c.id));
      } else leftSales.push(...n);
    }
    const leftCerts = certs.filter((c) => !used.has(c.id));
    if (leftSales.length === 1 && leftCerts.length === 1) {
      const [s, c] = [leftSales[0]!, leftCerts[0]!];
      used.add(c.id);
      lines.set(s.entryId, {
        entryId: s.entryId,
        status: 'mismatch',
        bookedAmount: s.amount,
        certifiedAmount: c.amount,
        certificateIds: [c.id],
      });
    } else if (leftSales.length > 0 && leftCerts.length > 0) {
      leftCerts.forEach((c) => used.add(c.id));
      for (const s of leftSales) {
        lines.set(s.entryId, {
          entryId: s.entryId,
          status: 'ambiguous',
          bookedAmount: s.amount,
          certificateIds: [],
          candidateEntryIds: leftSales.map((x) => x.entryId),
        });
      }
    } else {
      for (const s of leftSales) {
        lines.set(s.entryId, {
          entryId: s.entryId,
          status: 'missing',
          bookedAmount: s.amount,
          certificateIds: [],
        });
      }
    }
  }

  return {
    lines: sales.map((s) => lines.get(s.entryId)!),
    orphans: certificates.filter((c) => !used.has(c.id)),
  };
}
