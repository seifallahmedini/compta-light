import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/modules/auth/password.js';

/** Written by the native `argon2` package (m=65536, t=3, p=4) before the switch to WebAssembly. */
const NATIVE_HASH =
  '$argon2id$v=19$m=65536,t=3,p=4$9gy0wx2caJ6+sP36N2engg$dzdrkFPPri+pO8oRBfdlnNXKGsOdPiesYLFvha+r9zs';

describe('passwords', () => {
  it('hashes with argon2id and verifies its own hashes', async () => {
    const h = await hashPassword('correct-horse-battery');
    expect(h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(h, 'correct-horse-battery')).toBe(true);
    expect(await verifyPassword(h, 'wrong-horse-battery')).toBe(false);
  });

  it('still verifies hashes written by the native argon2 package', async () => {
    expect(await verifyPassword(NATIVE_HASH, 'demo-compta-light')).toBe(true);
    expect(await verifyPassword(NATIVE_HASH, 'autre-chose')).toBe(false);
  });

  it('refuses something that is not an argon2 hash', async () => {
    expect(await verifyPassword('not-a-hash', 'x')).toBe(false);
  });
});
