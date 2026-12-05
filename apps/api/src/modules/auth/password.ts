import { randomBytes } from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';

/**
 * Argon2id in WebAssembly (hash-wasm): no native module to compile, so `pnpm install` works on
 * any machine (the native `argon2` package needed Visual Studio's C++ tools on Windows). Hashes
 * are standard PHC strings ($argon2id$v=19$m=…), so those written by the native package still
 * verify. Parameters follow OWASP's argon2id baseline (19 MiB, 2 passes, 1 lane).
 */
export function hashPassword(password: string): Promise<string> {
  return argon2id({
    password,
    salt: randomBytes(16),
    memorySize: 19_456,
    iterations: 2,
    parallelism: 1,
    hashLength: 32,
    outputType: 'encoded',
  });
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2Verify({ password, hash });
  } catch {
    return false; // not an argon2 string
  }
}
