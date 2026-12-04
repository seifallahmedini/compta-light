import { describe, it } from 'vitest';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import rule from '../eslint-rules/no-number-money.js';

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parser: tseslint.parser } });

describe('U-002-09 no-number-money lint rule', () => {
  tester.run('no-number-money', rule, {
    valid: [
      'type A = { amount: Money }',
      'type A = { count: number }',
      'interface B { totalTtc: string }',
    ],
    invalid: [
      { code: 'type A = { amount: number }', errors: [{ messageId: 'useMoney' }] },
      { code: 'interface B { totalHt: number }', errors: [{ messageId: 'useMoney' }] },
      { code: 'class C { unitPrice: number = 0 }', errors: [{ messageId: 'useMoney' }] },
      { code: 'type D = { debit?: number }', errors: [{ messageId: 'useMoney' }] },
    ],
  });
});
