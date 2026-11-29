'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.QYZHUB_DATA_DIR
  ? path.resolve(process.env.QYZHUB_DATA_DIR)
  : path.join(PROJECT_ROOT, 'data');
const DB_PATH = path.join(DATA_DIR, 'qyzhub.sqlite');
const PEPPER_PATH = path.join(DATA_DIR, 'key-pepper.txt');

fs.mkdirSync(DATA_DIR, { recursive: true });

function loadPepper() {
  if (process.env.KEY_PEPPER) return process.env.KEY_PEPPER;
  if (fs.existsSync(PEPPER_PATH)) return fs.readFileSync(PEPPER_PATH, 'utf8').trim();
  const pepper = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(PEPPER_PATH, pepper, { mode: 0o600 });
  return pepper;
}

const pepper = loadPepper();
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    home_eyebrow TEXT NOT NULL,
    home_title TEXT NOT NULL,
    home_description TEXT NOT NULL,
    stats_json TEXT NOT NULL,
    about_title TEXT NOT NULL,
    about_description TEXT NOT NULL,
    pricing_title TEXT NOT NULL,
    pricing_description TEXT NOT NULL,
    contact_url TEXT NOT NULL,
    contact_label TEXT NOT NULL,
    footer_text TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    image_url TEXT NOT NULL,
    logo_url TEXT NOT NULL DEFAULT '',
    detail_title TEXT NOT NULL DEFAULT '',
    detail_description TEXT NOT NULL DEFAULT '',
    script_snippet TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    duration_days INTEGER NOT NULL,
    price_cents INTEGER NOT NULL,
    features_json TEXT NOT NULL DEFAULT '[]',
    highlight INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS license_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key_code TEXT NOT NULL UNIQUE,
    key_digest TEXT NOT NULL UNIQUE,
    plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
    identity_mode TEXT NOT NULL DEFAULT 'any',
    identity_value TEXT NOT NULL DEFAULT '',
    duration_days INTEGER NOT NULL DEFAULT 30,
    expires_at TEXT NOT NULL,
    max_uses INTEGER NOT NULL DEFAULT 0,
    uses INTEGER NOT NULL DEFAULT 0,
    banned INTEGER NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    last_used_at TEXT
  );

  CREATE TABLE IF NOT EXISTS script_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    version TEXT NOT NULL,
    content TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_digest TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip TEXT NOT NULL,
    key_hint TEXT NOT NULL,
    success INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    message TEXT NOT NULL,
    ip TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rate_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bucket TEXT NOT NULL,
    ip TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS config_backups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_keys_digest ON license_keys(key_digest);
  CREATE INDEX IF NOT EXISTS idx_attempts_ip_created ON attempts(ip, created_at);
  CREATE INDEX IF NOT EXISTS idx_script_active ON script_versions(active);
  CREATE INDEX IF NOT EXISTS idx_rate_bucket_ip ON rate_events(bucket, ip, created_at);
`);

// Bancos anteriores ao modal de detalhes não tinham estes campos.
for (const column of ['logo_url', 'detail_title', 'detail_description', 'script_snippet']) {
  const exists = db.prepare('PRAGMA table_info(games)').all().some((item) => item.name === column);
  if (!exists) db.exec(`ALTER TABLE games ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
}

const now = () => new Date().toISOString();

function seed() {
  const settingsCount = db.prepare('SELECT COUNT(*) AS n FROM settings').get().n;
  if (Number(settingsCount) === 0) {
    db.prepare(`
      INSERT INTO settings (
        id, home_eyebrow, home_title, home_description, stats_json,
        about_title, about_description, pricing_title, pricing_description,
        contact_url, contact_label, footer_text, updated_at
      ) VALUES (
        1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )
    `).run(
      'HUB ROBLOX',
      'Jogos, ferramentas e controle em um só lugar.',
      'O QyzHub reúne seus jogos favoritos e ferramentas em uma interface limpa. Escolha um plano, receba sua key e entre com o loader.',
      JSON.stringify([
        { value: '0', label: 'Jogos Ativos' },
        { value: '0', label: 'Jogadores Registrados' },
        { value: '24/7', label: 'Suporte 24/7h' },
      ]),
      'O que tem dentro',
      'Cada card representa um módulo do hub. Os nomes, descrições e imagens podem ser alterados no painel.',
      'Escolha seu acesso',
      'Planos simples, pagamento combinado pelo Discord e key liberada manualmente após a confirmação.',
      '#contato',
      'Falar no Discord',
      'QyzHub · acesso local para testes',
      now(),
    );
  }

  const gamesCount = db.prepare('SELECT COUNT(*) AS n FROM games').get().n;
  if (Number(gamesCount) === 0) {
    const insert = db.prepare(`
      INSERT INTO games (title, description, image_url, tags_json, active, position, created_at, updated_at)
      VALUES (?, ?, ?, ?, 1, ?, ?, ?)
    `);
    const games = [
      ['Blox Fruits', 'Treinamento, ilhas, frutas e suporte de progressão em um módulo só.', '', JSON.stringify(['Overworld', 'Treinamento'])] ,
      ['Adopt Me!', 'Coleção de pets, trocas e utilidades para o seu inventário.', '', JSON.stringify(['Pets', 'Trocas'])] ,
      ['Brookhaven RP', 'Ferramentas de roleplay, casa e mobilidade no mapa.', '', JSON.stringify(['Roleplay', 'Mapa'])],
      ['Pet Simulator 99', 'Farme, inventário e controle de pets em uma interface direta.', '', JSON.stringify(['Farm', 'Pets'])],
      ['Arise Crossover', 'Progressão rápida, ranks e suporte de missões diárias.', '', JSON.stringify(['Ranks', 'Missões'])],
      ['Grow a Garden', 'Plantio, colheita e gestão do seu jardim sem perder tempo.', '', JSON.stringify(['Jardim', 'Coleta'])],
    ];
    games.forEach((game, index) => insert.run(...game, index, now(), now()));
  }

  const plansCount = db.prepare('SELECT COUNT(*) AS n FROM plans').get().n;
  if (Number(plansCount) === 0) {
    const insert = db.prepare(`
      INSERT INTO plans (name, duration_days, price_cents, features_json, highlight, active, position, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
    `);
    const plans = [
      ['7 dias', 7, 1500, JSON.stringify(['Acesso completo ao hub', 'Todos os módulos liberados', '1 key por jogador']), 0],
      ['30 dias', 30, 3990, JSON.stringify(['Acesso completo ao hub', 'Todos os módulos liberados', 'Prioridade nas atualizações', '1 key por jogador']), 1],
      ['90 dias', 90, 9990, JSON.stringify(['Acesso completo ao hub', 'Todos os módulos liberados', 'Prioridade nas atualizações', 'Suporte direto']), 0],
    ];
    plans.forEach((plan, index) => insert.run(...plan, index, now(), now()));
  }

  const scriptCount = db.prepare('SELECT COUNT(*) AS n FROM script_versions').get().n;
  if (Number(scriptCount) === 0) {
    const configured = process.env.INITIAL_SCRIPT_PATH || '../QyzmuHub_fixed.lua';
    const scriptPath = path.resolve(PROJECT_ROOT, configured);
    let content = '-- QyzHub: envie INITIAL_SCRIPT_PATH apontando para o script original.\n';
    if (fs.existsSync(scriptPath)) content = fs.readFileSync(scriptPath, 'utf8');
    db.prepare('INSERT INTO script_versions (version, content, active, created_at) VALUES (?, ?, 1, ?)')
      .run('v1-importada', content, now());
  }
}

seed();

// Bancos criados antes da troca tinham rótulos genéricos. Só converte esse conjunto exato.
function migrateLegacyStats() {
  const row = db.prepare('SELECT stats_json FROM settings WHERE id = 1').get();
  if (!row) return;
  let stats;
  try { stats = JSON.parse(row.stats_json || '[]'); } catch { return; }
  if (!Array.isArray(stats) || stats.length !== 3) return;
  const normalize = (value) => String(value ?? '').normalize('NFD')
    .replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
  const labels = stats.map((item) => normalize(item.label));
  const legacy = ['jogos integrados', 'acesso ao hub', 'por jogador'];
  if (!legacy.every((label, index) => labels[index] === label)) return;
  const canonical = [
    { value: '0', label: 'Jogos Ativos' },
    { value: '0', label: 'Jogadores Registrados' },
    { value: '24/7', label: 'Suporte 24/7h' },
  ];
  db.prepare('UPDATE settings SET stats_json = ?, updated_at = ? WHERE id = 1')
    .run(JSON.stringify(canonical), now());
}

migrateLegacyStats();

function nowIso() {
  return now();
}

function settings() {
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get();
  return {
    ...row,
    stats: JSON.parse(row.stats_json || '[]'),
    updated_at: row.updated_at,
  };
}

function updateSettings(fields) {
  const allowed = [
    'home_eyebrow', 'home_title', 'home_description', 'stats_json',
    'about_title', 'about_description', 'pricing_title', 'pricing_description',
    'contact_url', 'contact_label', 'footer_text',
  ];
  const entries = allowed.filter((key) => Object.prototype.hasOwnProperty.call(fields, key));
  if (!entries.length) return settings();
  const sql = `UPDATE settings SET ${entries.map((key) => `${key} = ?`).join(', ')}, updated_at = ? WHERE id = 1`;
  db.prepare(sql).run(...entries.map((key) => fields[key]), now());
  return settings();
}

function games({ includeInactive = false } = {}) {
  const where = includeInactive ? '' : 'WHERE active = 1';
  return db.prepare(`SELECT * FROM games ${where} ORDER BY position ASC, id ASC`).all()
    .map((row) => ({ ...row, tags: JSON.parse(row.tags_json || '[]'), active: Boolean(row.active) }));
}

function plans({ includeInactive = false } = {}) {
  const where = includeInactive ? '' : 'WHERE active = 1';
  return db.prepare(`SELECT * FROM plans ${where} ORDER BY position ASC, id ASC`).all()
    .map((row) => ({
      ...row,
      features: JSON.parse(row.features_json || '[]'),
      active: Boolean(row.active),
      highlight: Boolean(row.highlight),
      price: Number(row.price_cents) / 100,
    }));
}

function keys() {
  return db.prepare(`
    SELECT k.id, k.key_code, k.plan_id, p.name AS plan_name, k.identity_mode,
           k.identity_value, k.duration_days, k.expires_at, k.max_uses, k.uses,
           k.banned, k.note, k.created_at, k.last_used_at
    FROM license_keys k LEFT JOIN plans p ON p.id = k.plan_id
    ORDER BY k.id DESC
  `).all().map((row) => ({ ...row, banned: Boolean(row.banned) }));
}

function scripts() {
  return db.prepare('SELECT id, version, LENGTH(content) AS size, active, created_at FROM script_versions ORDER BY id DESC').all()
    .map((row) => ({ ...row, active: Boolean(row.active), size: Number(row.size) }));
}

function activeScript() {
  return db.prepare('SELECT id, version, content FROM script_versions WHERE active = 1 ORDER BY id DESC LIMIT 1').get();
}

function metrics() {
  const count = (sql, ...params) => Number(db.prepare(sql).get(...params).n);
  const timestamp = now();
  return {
    games: count('SELECT COUNT(*) AS n FROM games WHERE active = 1'),
    plans: count('SELECT COUNT(*) AS n FROM plans WHERE active = 1'),
    players: count('SELECT COUNT(*) AS n FROM license_keys'),
    active_keys: count(
      'SELECT COUNT(*) AS n FROM license_keys WHERE banned = 0 AND expires_at > ?',
      timestamp,
    ),
    validations: count('SELECT COUNT(*) AS n FROM attempts WHERE success = 1'),
  };
}

function publicPayload() {
  return {
    settings: settings(),
    games: games(),
    plans: plans(),
    metrics: metrics(),
    generated_at: now(),
  };
}

function adminPayload() {
  return {
    settings: settings(),
    games: games({ includeInactive: true }),
    plans: plans({ includeInactive: true }),
    keys: keys(),
    scripts: scripts(),
    metrics: metrics(),
  };
}

function logEvent(kind, message, ip) {
  db.prepare('INSERT INTO events (kind, message, ip, created_at) VALUES (?, ?, ?, ?)')
    .run(kind, message, ip, now());
}

function logAttempt(ip, keyHint, success, reason) {
  db.prepare('INSERT INTO attempts (ip, key_hint, success, reason, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(ip, keyHint, success ? 1 : 0, reason, now());
}

function recentAttempts(ip, windowSeconds) {
  const cutoff = new Date(Date.now() - windowSeconds * 1000).toISOString();
  return Number(db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND created_at >= ?').get(ip, cutoff).n);
}

function consumeRate(bucket, ip, max, windowSeconds) {
  const cutoff = new Date(Date.now() - windowSeconds * 1000).toISOString();
  const used = Number(
    db.prepare('SELECT COUNT(*) AS n FROM rate_events WHERE bucket = ? AND ip = ? AND created_at >= ?')
      .get(bucket, ip, cutoff).n,
  );
  if (used >= max) return { allowed: false, used, remaining: 0 };
  db.prepare('INSERT INTO rate_events (bucket, ip, created_at) VALUES (?, ?, ?)')
    .run(bucket, ip, now());
  return { allowed: true, used: used + 1, remaining: Math.max(0, max - used - 1) };
}

function createSession(token, ttlSeconds) {
  const digest = require('node:crypto').createHash('sha256').update(token).digest('hex');
  db.prepare('INSERT INTO sessions (token_digest, created_at, expires_at) VALUES (?, ?, ?)')
    .run(digest, now(), new Date(Date.now() + ttlSeconds * 1000).toISOString());
}

function sessionExists(token) {
  if (!token) return false;
  const digest = require('node:crypto').createHash('sha256').update(token).digest('hex');
  const row = db.prepare('SELECT expires_at FROM sessions WHERE token_digest = ?').get(digest);
  if (!row) return false;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_digest = ?').run(digest);
    return false;
  }
  return true;
}

function deleteSession(token) {
  if (!token) return;
  const digest = require('node:crypto').createHash('sha256').update(token).digest('hex');
  db.prepare('DELETE FROM sessions WHERE token_digest = ?').run(digest);
}

function configSnapshot() {
  return {
    version: 1,
    exported_at: now(),
    settings: settings(),
    games: games({ includeInactive: true }),
    plans: plans({ includeInactive: true }),
  };
}

function configBackups() {
  return db.prepare('SELECT id, name, LENGTH(payload_json) AS size, created_at FROM config_backups ORDER BY id DESC').all()
    .map((row) => ({ ...row, size: Number(row.size) }));
}

function createConfigBackup(name) {
  const clean = String(name ?? '').trim().slice(0, 120) || `Config ${formatStamp()}`;
  db.prepare('INSERT INTO config_backups (name, payload_json, created_at) VALUES (?, ?, ?)')
    .run(clean, JSON.stringify(configSnapshot()), now());
  return configBackups();
}

function deleteConfigBackup(id) {
  db.prepare('DELETE FROM config_backups WHERE id = ?').run(id);
  return configBackups();
}

function restoreConfigBackup(id) {
  const row = db.prepare('SELECT payload_json FROM config_backups WHERE id = ?').get(id);
  if (!row) return false;
  applyConfig(JSON.parse(row.payload_json));
  return true;
}

function formatStamp() {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

function applyConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Configuração inválida.');
  }
  const recognized = config.version === 1
    || (config.settings && typeof config.settings === 'object')
    || Array.isArray(config.games)
    || Array.isArray(config.plans);
  if (!recognized) throw new Error('Formato de configuração não reconhecido.');

  const safeUrl = (value, fallback = '#contato') => {
    const raw = String(value ?? '').trim().slice(0, 500);
    if (!raw) return fallback;
    if (raw.startsWith('#') || raw.startsWith('/')) return raw;
    if (/^https:\/\//i.test(raw)) return raw;
    return fallback;
  };
  const safeImagePath = (value) => {
    const raw = String(value ?? '').trim().slice(0, 500);
    if (!raw) return '';
    if (raw.startsWith('/assets/')) return raw;
    if (/^https:\/\//i.test(raw)) return raw;
    return '';
  };
  const days = (value) => {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    return Number.isFinite(parsed) ? Math.min(3650, Math.max(1, parsed)) : 30;
  };

  const source = config.settings && typeof config.settings === 'object' ? config.settings : {};
  const asList = (value) => Array.isArray(value)
    ? value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)).slice(0, 100)
    : [];
  const asStrings = (value) => {
    if (Array.isArray(value)) return value.filter((item) => typeof item === 'string').slice(0, 12);
    if (typeof value !== 'string' || !value.trim()) return [];
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.filter((item) => typeof item === 'string').slice(0, 12);
    } catch {}
    return value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean).slice(0, 12);
  };
  const tags = (value) => JSON.stringify(asStrings(value).map((item) => item.slice(0, 60)));
  const pos = (value) => {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    return Number.isFinite(parsed) ? Math.min(9999, Math.max(0, parsed)) : 999;
  };

  const fields = {
    home_eyebrow: String(source.home_eyebrow ?? '').slice(0, 120),
    home_title: String(source.home_title ?? '').slice(0, 240),
    home_description: String(source.home_description ?? '').slice(0, 1200),
    stats_json: JSON.stringify(asList(source.stats).slice(0, 6).map((item) => ({
      value: String(item.value ?? '').slice(0, 40),
      label: String(item.label ?? '').slice(0, 80),
    }))),
    about_title: String(source.about_title ?? '').slice(0, 240),
    about_description: String(source.about_description ?? '').slice(0, 1200),
    pricing_title: String(source.pricing_title ?? '').slice(0, 240),
    pricing_description: String(source.pricing_description ?? '').slice(0, 1200),
    contact_url: safeUrl(source.contact_url),
    contact_label: String(source.contact_label ?? 'Falar no Discord').slice(0, 120),
    footer_text: String(source.footer_text ?? '').slice(0, 300),
  };

  db.exec('BEGIN IMMEDIATE');
  try {
    updateSettings(fields);

    if (Array.isArray(config.games)) {
      db.prepare('DELETE FROM games').run();
      const insert = db.prepare(`
        INSERT INTO games (
          title, description, image_url, logo_url, detail_title,
          detail_description, script_snippet, tags_json, active, position,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      asList(config.games).forEach((game, index) => {
        insert.run(
          String(game.title ?? '').slice(0, 120) || `Jogo ${index + 1}`,
          String(game.description ?? '').slice(0, 800),
          safeImagePath(game.image_url),
          safeImagePath(game.logo_url),
          String(game.detail_title ?? '').slice(0, 120),
          String(game.detail_description ?? '').slice(0, 4000),
          String(game.script_snippet ?? '').slice(0, 20000),
          tags(game.tags),
          game.active === false ? 0 : 1,
          pos(game.position),
          now(),
          now(),
        );
      });
    }

    if (Array.isArray(config.plans)) {
      db.prepare('DELETE FROM plans').run();
      const insert = db.prepare(`
        INSERT INTO plans (name, duration_days, price_cents, features_json, highlight, active, position, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      asList(config.plans).forEach((plan, index) => {
        const cents = Math.round(Number(plan.price_cents ?? Number(plan.price ?? 0) * 100));
        insert.run(
          String(plan.name ?? '').slice(0, 120) || `Plano ${index + 1}`,
          days(plan.duration_days),
          Number.isFinite(cents) ? Math.max(0, cents) : 0,
          tags(plan.features),
          plan.highlight === true ? 1 : 0,
          plan.active === false ? 0 : 1,
          pos(plan.position),
          now(),
          now(),
        );
      });
    }

    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function cleanup() {
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(cutoff);
  db.prepare('DELETE FROM attempts WHERE created_at < ?').run(cutoff);
  db.prepare('DELETE FROM rate_events WHERE created_at < ?').run(cutoff);
}

module.exports = {
  db,
  pepper,
  PROJECT_ROOT,
  DATA_DIR,
  DB_PATH,
  nowIso,
  settings,
  updateSettings,
  games,
  plans,
  keys,
  scripts,
  activeScript,
  publicPayload,
  adminPayload,
  metrics,
  logEvent,
  logAttempt,
  recentAttempts,
  consumeRate,
  configSnapshot,
  configBackups,
  createConfigBackup,
  deleteConfigBackup,
  restoreConfigBackup,
  applyConfig,
  createSession,
  sessionExists,
  deleteSession,
  cleanup,
};
