import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/**
 * Passwords and single-use links, on the standard library alone. Pure: no
 * database, no request — the I/O half is `session.ts` and `auth-actions.ts`.
 */

export const MIN_PASSWORD = 8;
const KEYLEN = 64;

const derive = (pw: string, salt: string) =>
  new Promise<Buffer>((res, rej) => scrypt(pw, salt, KEYLEN, (e, k) => (e ? rej(e) : res(k))));

/** `salt:hash`, both hex. */
export async function hashPassword(pw: string) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${(await derive(pw, salt)).toString("hex")}`;
}

export async function verifyPassword(pw: string, stored: string | null) {
  if (!stored) return false;
  const [salt, hex] = stored.split(":");
  if (!salt || !hex) return false;
  const expected = Buffer.from(hex, "hex");
  const actual = await derive(pw, salt);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Only the hash is stored, so a database read cannot mint a cookie or a link. */
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function mintToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

const TTL_MS = { SESSION: 30 * 864e5, INVITE: 7 * 864e5, RESET: 36e5 } as const;

export const tokenExpiry = (kind: keyof typeof TTL_MS, now = new Date()) =>
  new Date(now.getTime() + TTL_MS[kind]);

export const isLive = (t: { expiresAt: Date; usedAt: Date | null }, now = new Date()) =>
  t.usedAt === null && t.expiresAt.getTime() > now.getTime();
