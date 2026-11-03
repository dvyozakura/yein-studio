import crypto from 'node:crypto';

/** URL-safe random token. 24 bytes -> 32 chars. */
export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

export function sixDigitCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function roomCode(len = 6) {
  let s = '';
  for (let i = 0; i < len; i++) s += ROOM_ALPHABET[crypto.randomInt(0, ROOM_ALPHABET.length)];
  return s;
}
