import type { AiReading, RsCertificateReading } from '@compta/domain';
import type { ReadInput, ReceiptReader } from './reader.js';

/** A reader for tests and e2e: answers from a function, records the calls. */
export function createFakeReader(
  answer: (input: ReadInput) => AiReading | Promise<AiReading>,
  certificateAnswer: (
    input: ReadInput,
  ) => RsCertificateReading | Promise<RsCertificateReading> = () => SYNTHETIC_CERTIFICATE_READING,
): ReceiptReader & { calls: ReadInput[]; certificateCalls: ReadInput[] } {
  const calls: ReadInput[] = [];
  const certificateCalls: ReadInput[] = [];
  return {
    provider: 'anthropic',
    calls,
    certificateCalls,
    async read(input) {
      calls.push(input);
      return answer(input);
    },
    async readCertificate(input) {
      certificateCalls.push(input);
      return certificateAnswer(input);
    },
  };
}

const f = (value: string | null, confidence: 'high' | 'medium' | 'low' = 'high') => ({
  value,
  confidence,
  sourceText: value ?? '',
});

/** The reading of e2e/fixtures/owner/ticket-cafe.jpg (a made-up café ticket). */
export const CAFE_TICKET_READING: AiReading = {
  documentType: 'receipt',
  supplierNamePrinted: f('CAFÉ DES ARTS'),
  supplierNameLatin: f('Café des Arts'),
  supplierMf: f('1112223B/A/M/000'),
  clientName: f(null, 'low'),
  clientMf: f(null, 'low'),
  date: f('2026-12-04'),
  number: f('004512'),
  currency: f('TND'),
  rates: [{ ratePercent: '19', base: '10,504', tva: '1,996' }],
  totalHt: f('10,504', 'medium'),
  totalTva: f('1,996'),
  stamp: f(null, 'low'),
  totalTtc: f('12,500'),
};

/** A made-up certificate: invented payer and matricule, 1,5 % of 1 000,000 = 15,000. */
export const SYNTHETIC_CERTIFICATE_READING: RsCertificateReading = {
  payerName: f('Société Lac Informatique'),
  payerMf: f('7654321C/A/M/000'),
  date: f('2026-03-20'),
  reference: f('RS-2026-0187'),
  base: f('1.000,000'),
  rate: f('1,5'),
  amount: f('15,000'),
};
