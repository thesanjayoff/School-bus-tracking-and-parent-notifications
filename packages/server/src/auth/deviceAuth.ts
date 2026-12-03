import { createHash, timingSafeEqual } from "node:crypto";

export function hashDeviceSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function verifyDeviceSecret(secret: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashDeviceSecret(secret), "hex");
  const expected = Buffer.from(storedHash, "hex");
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}
