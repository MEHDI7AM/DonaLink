import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

const N = 2 ** 15;
const R = 8;
const P = 1;
const KEYLEN = 64;

function derive(password: string, salt: Buffer, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, KEYLEN, opts, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** scrypt$N$r$p$salt$hash — parameters are stored so they can be raised later without breaking old hashes. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, { N, r: R, p: P, maxmem: 128 * N * R * 2 });
  return ["scrypt", N, R, P, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const N_ = Number(n);
  const R_ = Number(r);
  const P_ = Number(p);
  const salt = Buffer.from(saltB64, "base64");
  const expected = Buffer.from(hashB64, "base64");
  try {
    const key = await derive(password, salt, { N: N_, r: R_, p: P_, maxmem: 128 * N_ * R_ * 2 });
    return key.length === expected.length && timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

/** A hash used to burn the same CPU time when the e-mail does not exist (prevents account enumeration by timing). */
export const DUMMY_HASH =
  "scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==";

export type PasswordCheck = { ok: true } | { ok: false; error: string };

export function checkPasswordStrength(password: string, minLength: number): PasswordCheck {
  if (password.length < minLength) return { ok: false, error: `Use at least ${minLength} characters.` };
  if (password.length > 200) return { ok: false, error: "That password is too long." };
  const common = ["password", "motdepasse", "123456789", "azertyuiop", "qwertyuiop", "donalink"];
  const lower = password.toLowerCase();
  if (common.some((c) => lower.includes(c))) return { ok: false, error: "That password is too easy to guess. Try a short sentence instead." };
  if (new Set(password).size < 5) return { ok: false, error: "Use a few different characters." };
  return { ok: true };
}
