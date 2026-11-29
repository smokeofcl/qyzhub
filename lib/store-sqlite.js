'use strict';

// Driver SQLite local. Mantem o comportamento de desenvolvimento
// e dos testes de fumaça. Toda funcao e assincrona para casar com o driver Supabase.

const fs = require('node:fs');
const path = require('node:path');
const base = require('./db');
const sec = require('./security');

const { db } = base;
const now = () => new Date().toISOString();

const PEPPER = base.pepper;

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function settings() {
  return base.settings();
}

async function updateSettings(fields) {
  return base.updateSettings(fields);
}

async function games(opts) {
  return base.games(opts);
}

async function createGame(data) {
  const timestamp = now();
  const info = db.prepare(`
    INSERT INTO games (
      title, description, image_url, logo_url, detail_title,
      detail_description, script_snippet, tags_json, active, position,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.title,
    data.description || '',
    data.image_url || '',
    data.logo_url || '',
    data.detail_title || '',
    data.detail_description || '',
    data.script_snippet || '',
    JSON.stringify(asArray(data.tags)),
    data.active === false ? 0 : 1,
    Number.isFinite(Number(data.position)) ? Number(data.position) : 0,
    timestamp,
    timestamp,
  );
  return Number(info.lastInsertRowid);
}

async function updateGame(id, data) {
  db.prepare(`
    UPDATE games SET
      title = ?, description = ?, image_url = ?, logo_url = ?,
      detail_title = ?, detail_description = ?, script_snippet = ?,
      tags_json = ?, active = ?, position = ?, updated_at = ?
    WHERE id = ?
  `).run(
    data.title,
    data.description || '',
    data.image_url || '',
    data.logo_url || '',
    data.detail_title || '',
    data.detail_description || '',
    data.script_snippet || '',
    JSON.stringify(asArray(data.tags)),
    data.active === false ? 0 : 1,
    Number.isFinite(Number(data.position)) ? Number(data.position) : 0,
    now(),
    Number(id),
  );
}

async function deleteGame(id) {
  db.prepare('DELETE FROM games WHERE id = ?').run(Number(id));
}

async function plans(opts) {
  return base.plans(opts);
}

async function createPlan(data) {
  const timestamp = now();
  const info = db.prepare(`
    INSERT INTO plans (name, duration_days, price_cents, features_json, highlight, active, position, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    data.name,
    Number(data.duration_days) || 30,
    Number(data.price_cents) || 0,
    JSON.stringify(asArray(data.features)),
    data.highlight ? 1 : 0,
    data.active === false ? 0 : 1,
    Number.isFinite(Number(data.position)) ? Number(data.position) : 0,
    timestamp,
    timestamp,
  );
  return Number(info.lastInsertRowid);
}

async function updatePlan(id, data) {
  db.prepare(`
    UPDATE plans SET
      name = ?, duration_days = ?, price_cents = ?, features_json = ?,
      highlight = ?, active = ?, position = ?, updated_at = ?
    WHERE id = ?
  `).run(
    data.name,
    Number(data.duration_days) || 30,
    Number(data.price_cents) || 0,
    JSON.stringify(asArray(data.features)),
    data.highlight ? 1 : 0,
    data.active === false ? 0 : 1,
    Number.isFinite(Number(data.position)) ? Number(data.position) : 0,
    now(),
    Number(id),
  );
}

async function deletePlan(id) {
  db.prepare('DELETE FROM plans WHERE id = ?').run(Number(id));
}

async function planDuration(planId) {
  if (!planId) return null;
  const row = db.prepare('SELECT duration_days FROM plans WHERE id = ?').get(Number(planId));
  return row ? Number(row.duration_days) : null;
}

async function keys() {
  return base.keys();
}

async function findKeyByDigest(digest) {
  const row = db.prepare('SELECT * FROM license_keys WHERE key_digest = ?').get(digest);
  return row || null;
}

async function createKeys(spec) {
  const issued = [];
  const insert = db.prepare(`
    INSERT INTO license_keys (
      key_code, key_digest, plan_id, identity_mode, identity_value, duration_days,
      expires_at, max_uses, uses, banned, note, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)
  `);
  for (let index = 0; index < spec.quantity; index += 1) {
    let code = '';
    let digest = '';
    let attempts = 0;
    do {
      code = sec.createKeyCode();
      digest = sec.keyDigest(PEPPER, code);
      attempts += 1;
    } while (db.prepare('SELECT 1 FROM license_keys WHERE key_digest = ?').get(digest) && attempts < 20);

    const info = insert.run(
      code,
      digest,
      spec.plan_id || null,
      spec.identity_mode,
      spec.identity_value,
      spec.duration_days,
      new Date(Date.now() + spec.duration_days * 24 * 3600 * 1000).toISOString(),
      spec.max_uses,
      spec.note,
      now(),
    );
    issued.push({ id: Number(info.lastInsertRowid), code });
  }
  return issued;
}

async function keyExists(id) {
  return db.prepare('SELECT id, expires_at FROM license_keys WHERE id = ?').get(Number(id)) || null;
}

async function consumeKeyUse(id) {
  db.prepare('UPDATE license_keys SET uses = uses + 1, last_used_at = ? WHERE id = ?').run(now(), Number(id));
}

async function renewKey(id, days) {
  const current = db.prepare('SELECT expires_at FROM license_keys WHERE id = ?').get(Number(id));
  if (!current) return false;
  const baseTime = Math.max(Date.now(), new Date(current.expires_at).getTime());
  db.prepare('UPDATE license_keys SET expires_at = ?, banned = 0 WHERE id = ?')
    .run(new Date(baseTime + days * 24 * 3600 * 1000).toISOString(), Number(id));
  return true;
}

async function setKeyBanned(id, banned) {
  db.prepare('UPDATE license_keys SET banned = ? WHERE id = ?').run(banned ? 1 : 0, Number(id));
}

async function deleteKey(id) {
  db.prepare('DELETE FROM license_keys WHERE id = ?').run(Number(id));
}

async function scripts() {
  return base.scripts();
}

async function scriptContent(id) {
  const row = db.prepare('SELECT id, version, content, active FROM script_versions WHERE id = ?').get(Number(id));
  return row ? { ...row, active: Boolean(row.active) } : null;
}

async function activeScript() {
  return base.activeScript() || null;
}

async function saveScript({ version, content, activate }) {
  if (activate) db.prepare('UPDATE script_versions SET active = 0').run();
  const info = db.prepare('INSERT INTO script_versions (version, content, active, created_at) VALUES (?, ?, ?, ?)')
    .run(version, content, activate ? 1 : 0, now());
  if (!activate) {
    const hasActive = db.prepare('SELECT 1 FROM script_versions WHERE active = 1 LIMIT 1').get();
    if (!hasActive) db.prepare('UPDATE script_versions SET active = 1 WHERE id = ?').run(Number(info.lastInsertRowid));
  }
  return Number(info.lastInsertRowid);
}

async function activateScript(id) {
  db.prepare('UPDATE script_versions SET active = 0').run();
  db.prepare('UPDATE script_versions SET active = 1 WHERE id = ?').run(Number(id));
}

async function deleteScript(id) {
  const target = db.prepare('SELECT active FROM script_versions WHERE id = ?').get(Number(id));
  db.prepare('DELETE FROM script_versions WHERE id = ?').run(Number(id));
  if (target && target.active) {
    const remaining = db.prepare('SELECT id FROM script_versions ORDER BY id DESC LIMIT 1').get();
    if (remaining) db.prepare('UPDATE script_versions SET active = 1 WHERE id = ?').run(remaining.id);
  }
}

async function metrics() {
  return base.metrics();
}

async function publicPayload() {
  return base.publicPayload();
}

async function adminPayload() {
  return base.adminPayload();
}

async function logEvent(kind, message, ip) {
  base.logEvent(kind, message, ip);
}

async function logAttempt(ip, keyHint, success, reason) {
  base.logAttempt(ip, keyHint, success, reason);
}

async function events(limit = 100) {
  return db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?').all(Number(limit) || 100);
}

async function recentAttempts(ip, windowSeconds) {
  return base.recentAttempts(ip, windowSeconds);
}

async function consumeRate(bucket, ip, max, windowSeconds) {
  return base.consumeRate(bucket, ip, max, windowSeconds);
}

async function createSession(token, ttlSeconds) {
  base.createSession(token, ttlSeconds);
}

async function sessionExists(token) {
  return base.sessionExists(token);
}

async function deleteSession(token) {
  base.deleteSession(token);
}

async function cleanup() {
  base.cleanup();
}

async function configSnapshot() {
  return base.configSnapshot();
}

async function configBackups() {
  return base.configBackups();
}

async function createConfigBackup(name) {
  return base.createConfigBackup(name);
}

async function deleteConfigBackup(id) {
  return base.deleteConfigBackup(id);
}

async function restoreConfigBackup(id) {
  return base.restoreConfigBackup(id);
}

async function applyConfig(config) {
  base.applyConfig(config);
}

async function uploadAsset(filename, buffer, contentType, folder = 'uploads') {
  const dir = folder === 'uploads'
    ? path.join(base.PROJECT_ROOT, 'public', 'assets', 'uploads')
    : path.join(base.PROJECT_ROOT, 'public', 'assets', 'images', folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), buffer);
  return folder === 'uploads' ? `/assets/uploads/${filename}` : `/assets/images/${folder}/${filename}`;
}

async function listAssets(folder) {
  const dir = path.join(base.PROJECT_ROOT, 'public', 'assets', 'images', folder);
  if (!fs.existsSync(dir)) return [];
  const allowed = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']);
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && allowed.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => ({ name: entry.name, url: `/assets/images/${folder}/${encodeURIComponent(entry.name)}` }))
    .sort((a, b) => (a.name === b.name ? 0 : a.name < b.name ? -1 : 1));
}

async function downloadAsset(folder, name) {
  const dir = path.resolve(base.PROJECT_ROOT, 'public', 'assets', 'images', folder);
  const file = path.resolve(dir, name);
  if (file !== dir && !file.startsWith(`${dir}${path.sep}`)) return null;
  if (!fs.existsSync(file)) return null;
  return { body: fs.readFileSync(file), contentType: '' };
}

module.exports = {
  driver: 'sqlite',
  PROJECT_ROOT: base.PROJECT_ROOT,
  pepper: PEPPER,
  pepperValue: () => PEPPER,
  nowIso: now,
  settings,
  updateSettings,
  games,
  createGame,
  updateGame,
  deleteGame,
  plans,
  createPlan,
  updatePlan,
  deletePlan,
  planDuration,
  keys,
  findKeyByDigest,
  createKeys,
  keyExists,
  consumeKeyUse,
  renewKey,
  setKeyBanned,
  deleteKey,
  scripts,
  scriptContent,
  activeScript,
  saveScript,
  activateScript,
  deleteScript,
  metrics,
  publicPayload,
  adminPayload,
  logEvent,
  logAttempt,
  events,
  recentAttempts,
  consumeRate,
  createSession,
  sessionExists,
  deleteSession,
  cleanup,
  configSnapshot,
  configBackups,
  createConfigBackup,
  deleteConfigBackup,
  restoreConfigBackup,
  applyConfig,
  uploadAsset,
  downloadAsset,
  listAssets,
};
