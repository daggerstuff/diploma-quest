// Two-step sign-in (DIP-175): RFC 6238 TOTP plus single-use recovery codes.
//
// The server has no dependencies, so the six pieces a TOTP authenticator needs are here
// rather than in a library: base32 (RFC 4648, unpadded), HOTP over HMAC-SHA1, the
// time-step counter, the ±1 step window a phone's clock drift needs, the otpauth:// URI
// every authenticator app understands, and recovery codes that are stored only as hashes.
import crypto from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;
const SECRET_BYTES = 20;
const RECOVERY_COUNT = 10;
const RECOVERY_LENGTH = 10;

export const TOTP_STEP_SECONDS = STEP_SECONDS;
export const RECOVERY_CODE_COUNT = RECOVERY_COUNT;

export function base32Encode(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[\s=-]/g, '');
  const bytes = [];
  let bits = 0;
  let value = 0;
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error('Invalid base32 character');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

// A 20-byte secret is 32 base32 characters: what every authenticator app accepts.
export function newSecret() {
  return base32Encode(crypto.randomBytes(SECRET_BYTES));
}

export function stepFor(time = Date.now(), stepSeconds = STEP_SECONDS) {
  return Math.floor(time / 1000 / stepSeconds);
}

export function hotp(secret, counter, digits = DIGITS) {
  const message = Buffer.alloc(8);
  message.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  message.writeUInt32BE(counter >>> 0, 4);
  const digest = crypto.createHmac('sha1', base32Decode(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function totp(secret, { time = Date.now(), stepSeconds = STEP_SECONDS, digits = DIGITS } = {}) {
  return hotp(secret, stepFor(time, stepSeconds), digits);
}

function sameCode(given, expected) {
  const a = Buffer.from(String(given));
  const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Accepts the neighbouring steps so a phone whose clock is off by one interval still
// works, and refuses any step at or below `lastStep` so a code cannot be replayed. The
// sentinel is -1 rather than 0 because step 0 (the Unix epoch) is a real counter.
export function verifyTotp(secret, code, { time = Date.now(), stepSeconds = STEP_SECONDS, window = 1, lastStep = -1 } = {}) {
  const given = String(code ?? '').replace(/\s/g, '');
  if (!new RegExp(`^\\d{${DIGITS}}$`).test(given)) return { ok: false, step: 0 };
  const current = stepFor(time, stepSeconds);
  for (let offset = -window; offset <= window; offset++) {
    const step = current + offset;
    if (step < 0 || step <= lastStep) continue;
    if (sameCode(given, hotp(secret, step))) return { ok: true, step };
  }
  return { ok: false, step: 0 };
}

export function otpauthUri({ secret, account, issuer = 'Diploma Quest' }) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams({ secret, issuer, algorithm: 'SHA1', digits: String(DIGITS), period: String(STEP_SECONDS) });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function normalizeRecovery(code) {
  return String(code ?? '').toUpperCase().replace(/[^A-Z2-7]/g, '');
}

export function newRecoveryCodes(count = RECOVERY_COUNT) {
  const codes = [];
  while (codes.length < count) {
    const raw = base32Encode(crypto.randomBytes(7));
    const code = raw.slice(0, RECOVERY_LENGTH);
    if (!codes.includes(code)) codes.push(code);
  }
  return codes;
}

export function formatRecovery(code) {
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

export function hashRecovery(code) {
  return crypto.createHash('sha256').update(normalizeRecovery(code)).digest('hex');
}
