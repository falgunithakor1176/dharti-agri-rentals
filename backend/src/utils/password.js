import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';

const DUMMY_HASH_CACHE = { rounds: null, hash: null };

export async function hashPassword(plainPassword, rounds = 12) {
  return bcrypt.hash(plainPassword, rounds);
}

export async function verifyPassword(plainPassword, passwordHash) {
  return bcrypt.compare(plainPassword, passwordHash);
}

/**
 * Generates a cryptographically random temporary password containing upper, lower,
 * digit, and symbol characters (ambiguous chars omitted for easier verbal/SMS sharing).
 */
export function generateTemporaryPassword(length = 14) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;

  const chars = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];

  while (chars.length < length) {
    chars.push(all[crypto.randomInt(all.length)]);
  }

  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

/**
 * Used when a login phone does not exist so response timing stays comparable
 * to an actual bcrypt password check.
 */
export async function dummyVerifyPassword(plainPassword, rounds = 12) {
  if (!DUMMY_HASH_CACHE.hash || DUMMY_HASH_CACHE.rounds !== rounds) {
    DUMMY_HASH_CACHE.rounds = rounds;
    DUMMY_HASH_CACHE.hash = await bcrypt.hash('dharti-dummy-timing-shield', rounds);
  }
  await bcrypt.compare(plainPassword, DUMMY_HASH_CACHE.hash);
}
