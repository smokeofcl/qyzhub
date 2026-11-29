'use strict';

const crypto = require('node:crypto');

const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function normalizeKey(value) {
  return String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function randomChars(count) {
  const bytes = crypto.randomBytes(count);
  let out = '';
  for (const byte of bytes) out += KEY_ALPHABET[byte % KEY_ALPHABET.length];
  return out;
}

function createKeyCode() {
  const block = () => randomChars(4);
  return `QYZH-${block()}-${block()}-${block()}`;
}

function keyDigest(pepper, key) {
  return crypto.createHmac('sha256', pepper).update(normalizeKey(key)).digest('hex');
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function timingSafeEqualText(a, b) {
  const left = Buffer.from(String(a ?? ''), 'utf8');
  const right = Buffer.from(String(b ?? ''), 'utf8');
  if (left.length !== right.length) {
    crypto.timingSafeEqual(left, left);
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

function passwordDigest(password, salt) {
  return crypto.scryptSync(String(password), salt, 64, {
    N: 32768,
    r: 8,
    p: 1,
    maxmem: 96 * 1024 * 1024,
  }).toString('hex');
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return `scrypt$${salt}$${passwordDigest(password, salt)}`;
}

function verifyPassword(password, stored) {
  const parts = String(stored ?? '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const actual = passwordDigest(password, parts[1]);
  return timingSafeEqualText(actual, parts[2]);
}

function createSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function csrfToken(pepper, sessionToken) {
  if (!sessionToken) return '';
  return crypto.createHmac('sha256', pepper).update(`csrf:${sessionToken}`).digest('base64url');
}

function csrfValid(pepper, sessionToken, provided) {
  const expected = csrfToken(pepper, sessionToken);
  if (!expected || !provided) return false;
  return timingSafeEqualText(expected, String(provided));
}

function maskKey(code) {
  const clean = normalizeKey(code);
  if (clean.length < 8) return '***';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function clampInt(value, min, max, fallback) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

module.exports = {
  normalizeKey,
  createKeyCode,
  keyDigest,
  sha256,
  timingSafeEqualText,
  hashPassword,
  verifyPassword,
  createSessionToken,
  csrfToken,
  csrfValid,
  maskKey,
  clampInt,
  parseJsonArray,
};
