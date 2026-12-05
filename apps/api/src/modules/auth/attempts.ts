import { AppError } from '../../errors.js';

/**
 * Failed-attempt counter per key (an email, an invitation), whatever the caller's IP: the IP
 * rate limits stop one machine, this stops a slow guess spread across many.
 * In memory, so per API process: enough for the single-instance MVP; move it to Postgres or
 * Redis before running several instances.
 */
export function attemptLimiter(opts: { max: number; windowMs: number }) {
  const failures = new Map<string, { count: number; resetAt: number }>();

  const current = (key: string, now = Date.now()) => {
    const f = failures.get(key);
    if (!f || f.resetAt <= now) {
      failures.delete(key);
      return null;
    }
    return f;
  };

  return {
    /** Throws 429 once `max` failures are recorded for the key within the window. */
    check(key: string): void {
      const f = current(key);
      if (f && f.count >= opts.max) {
        const minutes = Math.max(1, Math.ceil((f.resetAt - Date.now()) / 60_000));
        throw new AppError(
          429,
          'TOO_MANY_ATTEMPTS',
          `Trop d’essais : réessayez dans ${minutes} minute${minutes > 1 ? 's' : ''}`,
        );
      }
    },
    fail(key: string): void {
      const now = Date.now();
      const f = current(key, now);
      if (f) f.count += 1;
      else failures.set(key, { count: 1, resetAt: now + opts.windowMs });
      // Keep the map bounded: drop expired keys now and then.
      if (failures.size > 10_000) for (const k of failures.keys()) current(k, now);
    },
    clear(key: string): void {
      failures.delete(key);
    },
  };
}
