/**
 * Money in Tunisian dinars, held as an integer number of millimes (1 DT = 1000 millimes).
 * Never use a JavaScript `number` for money: it is a float.
 */
export class InvalidMoney extends Error {
  constructor(input: unknown) {
    super(`Invalid money amount: ${String(input)}`);
    this.name = 'InvalidMoney';
  }
}

const MONEY_PATTERN = /^(-)?(\d+)(?:\.(\d{1,3}))?$/;
const SCALE = 1000n;

export class Money {
  private constructor(readonly millimes: bigint) {}

  static zero(): Money {
    return new Money(0n);
  }

  static fromMillimes(millimes: bigint): Money {
    if (typeof millimes !== 'bigint') throw new InvalidMoney(millimes);
    return new Money(millimes);
  }

  /** Parses "1234.567", "12.5", "-3". Decimal point only, at most 3 decimals. */
  static fromString(input: string): Money {
    if (typeof input !== 'string') throw new InvalidMoney(input);
    const match = MONEY_PATTERN.exec(input.trim());
    if (!match) throw new InvalidMoney(input);
    const [, sign, whole, fraction = ''] = match;
    const millimes = BigInt(whole!) * SCALE + BigInt(fraction.padEnd(3, '0'));
    return new Money(sign ? -millimes : millimes);
  }

  /**
   * Parses an amount as typed in the French UI: spaces (incl. narrow no-break) as thousands
   * separators, comma or point as decimal mark. Returns null if it is not an amount.
   */
  static parseInput(input: string): Money | null {
    let s = input
      .trim()
      .replace(/[\s\u00a0\u202f]/g, '')
      .replace(/DT$/i, '');
    if (!s) return null;
    if (s.includes(',') && s.includes('.')) {
      // "1.234,50": points are thousands separators.
      s = s.replace(/\./g, '').replace(',', '.');
    } else s = s.replace(',', '.');
    try {
      return Money.fromString(s);
    } catch {
      return null;
    }
  }

  add(other: Money): Money {
    return new Money(this.millimes + other.millimes);
  }

  sub(other: Money): Money {
    return new Money(this.millimes - other.millimes);
  }

  neg(): Money {
    return new Money(-this.millimes);
  }

  abs(): Money {
    return this.millimes < 0n ? this.neg() : this;
  }

  isZero(): boolean {
    return this.millimes === 0n;
  }

  isNegative(): boolean {
    return this.millimes < 0n;
  }

  isPositive(): boolean {
    return this.millimes > 0n;
  }

  compare(other: Money): -1 | 0 | 1 {
    if (this.millimes === other.millimes) return 0;
    return this.millimes > other.millimes ? 1 : -1;
  }

  equals(other: Money): boolean {
    return this.millimes === other.millimes;
  }

  /** Applies a rate in basis points (1900 = 19 %), rounding half away from zero to the millime. */
  percentOf(rateBasisPoints: number): Money {
    if (!Number.isInteger(rateBasisPoints)) throw new Error('Rate must be integer basis points');
    const product = this.millimes * BigInt(rateBasisPoints);
    const divisor = 10000n;
    const negative = product < 0n;
    const absProduct = negative ? -product : product;
    let quotient = absProduct / divisor;
    if ((absProduct % divisor) * 2n >= divisor) quotient += 1n;
    return new Money(negative ? -quotient : quotient);
  }

  /** Canonical decimal string with 3 decimals, e.g. "-1234.500". Used for the database and JSON. */
  toString(): string {
    const negative = this.millimes < 0n;
    const abs = negative ? -this.millimes : this.millimes;
    const whole = abs / SCALE;
    const fraction = (abs % SCALE).toString().padStart(3, '0');
    return `${negative ? '-' : ''}${whole}.${fraction}`;
  }

  toJSON(): string {
    return this.toString();
  }

  /** French display: "1 234 567,891 DT". */
  format(): string {
    const [whole, fraction] = this.toString().split('.') as [string, string];
    const negative = whole.startsWith('-');
    const digits = negative ? whole.slice(1) : whole;
    const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${negative ? '-' : ''}${grouped},${fraction} DT`;
  }

  static sum(values: Iterable<Money>): Money {
    let total = 0n;
    for (const value of values) total += value.millimes;
    return new Money(total);
  }
}
