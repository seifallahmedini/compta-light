import type { AiProvider, AiReading } from '@compta/domain';

export type ReadableMime = 'application/pdf' | 'image/jpeg' | 'image/png';

export interface ReadInput {
  bytes: Buffer;
  mime: ReadableMime;
  model: string;
}

/**
 * Reads a receipt or an invoice into structured values. The real one calls Claude; tests and
 * e2e use a fake. Implementations throw on failure; `AiTimeoutError` when too slow.
 */
export interface ReceiptReader {
  /** Who reads: the consent screen names it. */
  readonly provider: AiProvider;
  read(input: ReadInput): Promise<AiReading>;
}

export class AiTimeoutError extends Error {
  constructor() {
    super('AI reading timed out');
    this.name = 'AiTimeoutError';
  }
}
