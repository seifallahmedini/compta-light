import { describe, expect, it } from 'vitest';
import { SignupInputSchema } from './auth.js';

const valid = {
  companyName: 'TitanCore SUARL',
  matriculeFiscal: '1234567A/M/A/000',
  email: 'seif@titancore.tn',
  password: 'correct-horse-battery',
};

describe('auth schemas', () => {
  it('U-005-01 requires a valid email and a password of at least 10 characters', () => {
    const r = SignupInputSchema.safeParse({ ...valid, password: 'short' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['password']);
    expect(SignupInputSchema.safeParse({ ...valid, email: 'nope' }).success).toBe(false);
  });

  it('U-005-02 requires the matricule fiscal', () => {
    const r = SignupInputSchema.safeParse({ ...valid, matriculeFiscal: '  ' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['matriculeFiscal']);
  });

  it('U-005-03 normalises the email', () => {
    const r = SignupInputSchema.parse({ ...valid, email: ' Seif@X.TN ' });
    expect(r.email).toBe('seif@x.tn');
  });
});
