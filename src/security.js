import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const N = 16384, R = 8, P = 1, KEYLEN = 64;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  const [alg, n, r, p, saltB64, keyB64] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scryptAsync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: +n, r: +r, p: +p });
  return timingSafeEqual(key, expected);
}

// Used when the phone is unknown so response time doesn't reveal whether an account exists.
export const DUMMY_HASH = await hashPassword('dummy-password-for-timing');

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenId = (token) => createHash('sha256').update(token).digest('hex');

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Libyan mobile numbers only. Returns "2189XXXXXXXX" or null. */
export function normalizePhone(input) {
  if (typeof input !== 'string') return null;
  let s = input.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d))).replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)));
  s = s.replace(/[\s\-().]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  if (s.startsWith('00')) s = s.slice(2);
  if (/^09\d{8}$/.test(s)) s = '218' + s.slice(1);
  else if (/^9\d{8}$/.test(s)) s = '218' + s;
  return /^2189[1-6]\d{7}$/.test(s) ? s : null;
}

/** Tiny in-memory limiter: max `limit` hits per `windowMs` per key. */
export function createLimiter(limit, windowMs) {
  const hits = new Map();
  return {
    hit(key, now = Date.now()) {
      const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
      arr.push(now);
      hits.set(key, arr);
      if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
      return arr.length <= limit;
    },
    reset() { hits.clear(); },
  };
}
