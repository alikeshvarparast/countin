import { createHash, timingSafeEqual } from "node:crypto";

/** Constant-time string compare. Hashes first so unequal lengths do not throw. */
export function secretsEqual(left: string, right: string) {
  const a = createHash("sha256").update(left).digest();
  const b = createHash("sha256").update(right).digest();
  return timingSafeEqual(a, b);
}
