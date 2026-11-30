'use strict';

// Driver Supabase/Postgres. Toda função é assíncrona.
// Nenhum estado em memória: cada request na Vercel é isolado.

const sb = require('./supabase');
const sec = require('./security');
const path = require('node:path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const PEPPER = process.env.KEY_PEPPER || '';
const now = () => new Date().toISOString();

function pepperValue() {
  if (!PEPPER) {
    throw new Error('KEY_PEPPER ausente. Defina uma string longa e aleatoria nas variaveis de ambiente.');
  }
  return PEPPER;
}

function iso(value) {
  if (!value) return value;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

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

// ---------------------------------------------------------------- settings

async function settings() {
  const row = await sb.selectOne('settings', { filter: 'id=eq.1' });
  if (!row) {
    return {
      id: 1,
      home_eyebrow: '',
      home_title: '',
      home_description: '',
      stats: [],
      about_title: '',
      about_description: '',
      pricing_title: '',
      pricing_description: '',
      contact_url: '#contato',
      contact_label: 'Falar no Discord',
      footer_text: '',
      updated_at: now(),
    };
  }
  return { ...row, stats: asArray(row.stats_json), updated_at: iso(row.updated_at) };
}

async function updateSettings(fields) {
  const allowed = [
    'home_eyebrow', 'home_title', 'home_description', 'stats_json',
    'about_title', 'about_description', 'pricing_title', 'pricing_description',
    'contact_url', 'contact_label', 'footer_text',
  ];
  const patch = { updated_at: now() };
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(fields, key)) patch[key] = fields[key];
  }
  await sb.update('settings', 'id=eq.1', patch);
  return settings();
}

// ------------------------------------------------------------------- games

function gameRow(data) {
  return {
    title: data.title,
    description: data.description || '',
    image_url: data.image_url || '',
    logo_url: data.logo_url || '',
    detail_title: data.detail_title || '',
    detail_description: data.detail_description || '',
    script_snippet: data.script_snippet || '',
    tags_json: asArray(data.tags),
    active: data.active !== false,
    position: Number.isFinite(Number(data.position)) ? Number(data.position) : 0,
    created_at: now(),
    updated_at: now(),
  };
}

async function games({ includeInactive = false } = {}) {
  const rows = await sb.select('games', {
    filter: includeInactive ? '' : 'active=eq.true',
    order: 'position.asc,id.asc',
  });
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    ...row,
    tags: asArray(row.tags_json),
    active: Boolean(row.active),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  }));
}

async function createGame(data) {
  const row = await sb.insert('games', gameRow(data));
  return row && row.id ? Number(row.id) : null;
}

async function updateGame(id, data) {
  const patch = gameRow(data);
  delete patch.created_at;
  await sb.update('games', `id=eq.${Number(id)}`, patch);
}

async function deleteGame(id) {
  await sb.remove('games', `id=eq.${Number(id)}`);
}

// ------------------------------------------------------------------- plans

function planRow(data) {
  return {
    name: data.name,
    duration_days: Number(data.duration_days) || 30,
    price_cents: Number(data.price_cents) || 0,
    features_json: asArray(data.features),
    highlight: Boolean(data.highlight),
    active: data.active !== false,
    position: Number.isFinite(Number(data.position)) ? Number(data.position) : 0,
    created_at: now(),
    updated_at: now(),
  };
}

async function plans({ includeInactive = false } = {}) {
  const rows = await sb.select('plans', {
    filter: includeInactive ? '' : 'active=eq.true',
    order: 'position.asc,id.asc',
  });
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    ...row,
    features: asArray(row.features_json),
    active: Boolean(row.active),
    highlight: Boolean(row.highlight),
    price: Number(row.price_cents) / 100,
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  }));
}

async function createPlan(data) {
  const row = await sb.insert('plans', planRow(data));
  return row && row.id ? Number(row.id) : null;
}

async function updatePlan(id, data) {
  const patch = planRow(data);
  delete patch.created_at;
  await sb.update('plans', `id=eq.${Number(id)}`, patch);
}

async function deletePlan(id) {
  await sb.remove('plans', `id=eq.${Number(id)}`);
}

async function planDuration(planId) {
  if (!planId) return null;
  const row = await sb.selectOne('plans', { columns: 'duration_days', filter: `id=eq.${Number(planId)}` });
  return row ? Number(row.duration_days) : null;
}

// -------------------------------------------------------------- license_keys

async function keys() {
  const rows = await sb.select('license_keys', {
    columns: 'id,key_code,plan_id,identity_mode,identity_value,duration_days,expires_at,max_uses,uses,banned,note,created_at,last_used_at,plans(name)',
    order: 'id.desc',
  });
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    ...row,
    plan_name: row.plans ? row.plans.name : null,
    plans: undefined,
    banned: Boolean(row.banned),
    expires_at: iso(row.expires_at),
    created_at: iso(row.created_at),
    last_used_at: iso(row.last_used_at),
  }));
}

async function findKeyByDigest(digest) {
  const row = await sb.selectOne('license_keys', { filter: `key_digest=eq.${encodeURIComponent(digest)}` });
  if (!row) return null;
  return { ...row, banned: Boolean(row.banned), expires_at: iso(row.expires_at) };
}

async function digestExists(digest) {
  const row = await sb.selectOne('license_keys', { columns: 'id', filter: `key_digest=eq.${encodeURIComponent(digest)}` });
  return Boolean(row);
}

async function createKeys(spec) {
  const rows = [];
  for (let index = 0; index < spec.quantity; index += 1) {
    let code = '';
    let digest = '';
    let attempts = 0;
    do {
      code = sec.createKeyCode();
      digest = sec.keyDigest(pepperValue(), code);
      attempts += 1;
    } while (await digestExists(digest) && attempts < 20);

    const row = await sb.insert('license_keys', {
      key_code: code,
      key_digest: digest,
      plan_id: spec.plan_id || null,
      identity_mode: spec.identity_mode,
      identity_value: spec.identity_value,
      duration_days: spec.duration_days,
      expires_at: new Date(Date.now() + spec.duration_days * 24 * 3600 * 1000).toISOString(),
      max_uses: spec.max_uses,
      uses: 0,
      banned: false,
      note: spec.note,
      created_at: now(),
    });
    rows.push({ id: Number(row.id), code });
  }
  return rows;
}

async function keyExists(id) {
  const row = await sb.selectOne('license_keys', { columns: 'id,expires_at', filter: `id=eq.${Number(id)}` });
  return row || null;
}

async function consumeKeyUse(id) {
  const fresh = await sb.selectOne('license_keys', { columns: 'uses', filter: `id=eq.${Number(id)}` });
  if (!fresh) return;
  await sb.update('license_keys', `id=eq.${Number(id)}`, {
    uses: Number(fresh.uses || 0) + 1,
    last_used_at: now(),
  });
}

async function renewKey(id, days) {
  const row = await keyExists(id);
  if (!row) return false;
  const base = Math.max(Date.now(), new Date(row.expires_at).getTime());
  await sb.update('license_keys', `id=eq.${Number(id)}`, {
    expires_at: new Date(base + days * 24 * 3600 * 1000).toISOString(),
    banned: false,
  });
  return true;
}

async function setKeyBanned(id, banned) {
  await sb.update('license_keys', `id=eq.${Number(id)}`, { banned: Boolean(banned) });
}

async function deleteKey(id) {
  await sb.remove('license_keys', `id=eq.${Number(id)}`);
}

// ---------------------------------------------------------- script_versions

async function scripts() {
  const rows = await sb.select('script_versions', {
    columns: 'id,version,content,active,created_at',
    order: 'id.desc',
  });
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    id: row.id,
    version: row.version,
    size: Buffer.byteLength(String(row.content || ''), 'utf8'),
    active: Boolean(row.active),
    created_at: iso(row.created_at),
  }));
}

async function scriptContent(id) {
  const row = await sb.selectOne('script_versions', {
    columns: 'id,version,content,active',
    filter: `id=eq.${Number(id)}`,
  });
  return row ? { ...row, active: Boolean(row.active) } : null;
}

async function activeScript() {
  const rows = await sb.select('script_versions', {
    columns: 'id,version,content',
    filter: 'active=eq.true',
    order: 'id.desc',
    limit: 1,
  });
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

async function saveScript({ version, content, activate }) {
  if (activate) await sb.update('script_versions', 'active=eq.true', { active: false });
  const row = await sb.insert('script_versions', {
    version,
    content,
    active: Boolean(activate),
    created_at: now(),
  });
  if (!activate) {
    const anyActive = await sb.selectOne('script_versions', { columns: 'id', filter: 'active=eq.true' });
    if (!anyActive) await sb.update('script_versions', `id=eq.${Number(row.id)}`, { active: true });
  }
  return Number(row.id);
}

async function activateScript(id) {
  await sb.update('script_versions', 'active=eq.true', { active: false });
  await sb.update('script_versions', `id=eq.${Number(id)}`, { active: true });
}

async function deleteScript(id) {
  const target = await sb.selectOne('script_versions', { columns: 'id,active', filter: `id=eq.${Number(id)}` });
  await sb.remove('script_versions', `id=eq.${Number(id)}`);
  if (target && target.active) {
    const remaining = await sb.select('script_versions', { columns: 'id', order: 'id.desc', limit: 1 });
    if (Array.isArray(remaining) && remaining.length) {
      await sb.update('script_versions', `id=eq.${Number(remaining[0].id)}`, { active: true });
    }
  }
}

// ----------------------------------------------------------------- metrics

async function metrics() {
  const [gamesCount, plansCount, players, activeKeys, validations] = await Promise.all([
    sb.countOf('games', 'active=eq.true'),
    sb.countOf('plans', 'active=eq.true'),
    sb.countOf('license_keys'),
    sb.countOf('license_keys', `banned=eq.false&expires_at=gt.${now()}`),
    sb.countOf('attempts', 'success=eq.true'),
  ]);
  return {
    games: gamesCount,
    plans: plansCount,
    players,
    active_keys: activeKeys,
    validations,
  };
}

async function publicPayload() {
  const [settingsRow, gamesList, plansList, metricsRow] = await Promise.all([
    settings(), games(), plans(), metrics(),
  ]);
  return {
    settings: settingsRow,
    games: gamesList,
    plans: plansList,
    metrics: metricsRow,
    generated_at: now(),
  };
}

async function adminPayload() {
  const [settingsRow, gamesList, plansList, keysList, scriptsList, metricsRow] = await Promise.all([
    settings(),
    games({ includeInactive: true }),
    plans({ includeInactive: true }),
    keys(),
    scripts(),
    metrics(),
  ]);
  return {
    settings: settingsRow,
    games: gamesList,
    plans: plansList,
    keys: keysList,
    scripts: scriptsList,
    metrics: metricsRow,
  };
}

// ------------------------------------------------------------------- logs

async function logEvent(kind, message, ip) {
  await sb.insert('events', { kind, message, ip: ip || '', created_at: now() });
}

async function logAttempt(ip, keyHint, success, reason) {
  await sb.insert('attempts', {
    ip,
    key_hint: keyHint,
    success: Boolean(success),
    reason,
    created_at: now(),
  });
}

async function events(limit = 100) {
  return sb.select('events', { order: 'id.desc', limit });
}

// --------------------------------------------------------------- rate limit

async function recentAttempts(ip, windowSeconds) {
  const value = await sb.rpc('recent_attempts', { p_ip: ip, p_window_seconds: windowSeconds });
  return Number(value || 0);
}

async function consumeRate(bucket, ip, max, windowSeconds) {
  const value = await sb.rpc('consume_rate', {
    p_bucket: bucket,
    p_ip: ip,
    p_max: max,
    p_window_seconds: windowSeconds,
  });
  const parsed = typeof value === 'string' ? JSON.parse(value) : value;
  return {
    allowed: Boolean(parsed && parsed.allowed),
    used: Number(parsed && parsed.used) || 0,
    remaining: Number(parsed && parsed.remaining) || 0,
  };
}

// ---------------------------------------------------------------- sessions

async function createSession(token, ttlSeconds) {
  const digest = sec.sha256(token);
  await sb.insert('sessions', {
    token_digest: digest,
    created_at: now(),
    expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
  });
}

async function sessionExists(token) {
  if (!token) return false;
  const digest = sec.sha256(token);
  const row = await sb.selectOne('sessions', {
    columns: 'expires_at',
    filter: `token_digest=eq.${encodeURIComponent(digest)}`,
  });
  if (!row) return false;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await sb.remove('sessions', `token_digest=eq.${encodeURIComponent(digest)}`);
    return false;
  }
  return true;
}

async function deleteSession(token) {
  if (!token) return;
  await sb.remove('sessions', `token_digest=eq.${encodeURIComponent(sec.sha256(token))}`);
}

async function cleanup() {
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  await Promise.all([
    sb.remove('sessions', `expires_at=lt.${cutoff}`),
    sb.remove('attempts', `created_at=lt.${cutoff}`),
    sb.remove('rate_events', `created_at=lt.${cutoff}`),
  ]);
}

// ----------------------------------------------------------------- config

async function configSnapshot() {
  const [settingsRow, gamesList, plansList] = await Promise.all([
    settings(), games({ includeInactive: true }), plans({ includeInactive: true }),
  ]);
  return {
    version: 1,
    exported_at: now(),
    settings: settingsRow,
    games: gamesList,
    plans: plansList,
  };
}

async function configBackups() {
  const rows = await sb.select('config_backups', {
    columns: 'id,name,payload_json,created_at',
    order: 'id.desc',
  });
  return (Array.isArray(rows) ? rows : []).map((row) => ({
    id: row.id,
    name: row.name,
    size: Buffer.byteLength(JSON.stringify(row.payload_json || {}), 'utf8'),
    created_at: iso(row.created_at),
  }));
}

async function createConfigBackup(name) {
  const clean = String(name ?? '').trim().slice(0, 120) || `Config ${now().slice(0, 16).replace('T', ' ')}`;
  const snapshot = await configSnapshot();
  await sb.insert('config_backups', { name: clean, payload_json: snapshot, created_at: now() });
  return configBackups();
}

async function deleteConfigBackup(id) {
  await sb.remove('config_backups', `id=eq.${Number(id)}`);
  return configBackups();
}

async function restoreConfigBackup(id) {
  const row = await sb.selectOne('config_backups', { columns: 'payload_json', filter: `id=eq.${Number(id)}` });
  if (!row) return false;
  await applyConfig(row.payload_json);
  return true;
}

async function applyConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('Configuração inválida.');
  }
  const recognized = config.version === 1
    || (config.settings && typeof config.settings === 'object')
    || Array.isArray(config.games)
    || Array.isArray(config.plans);
  if (!recognized) throw new Error('Formato de configuração não reconhecido.');
  await sb.rpc('apply_config', { p_config: config });
}

// ------------------------------------------------------------------ assets

const ASSET_FOLDERS = new Set(['uploads', 'logo', 'banner', 'games', 'dashboard', 'float']);

function assertAssetPath(folder, name) {
  if (!ASSET_FOLDERS.has(folder)) throw new Error('Pasta de imagem inválida.');
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..') || name.length > 240) {
    throw new Error('Nome de imagem inválido.');
  }
}

// As imagens passam pelo próprio host mesmo quando o bucket é privado.
function assetUrl(folder, name) {
  return `/api/asset/${encodeURIComponent(folder)}/${encodeURIComponent(name)}`;
}

async function uploadAsset(filename, buffer, contentType, folder = 'uploads') {
  if (!sb.configured()) throw new Error('Upload exige Supabase Storage configurado.');
  assertAssetPath(folder, filename);
  await sb.uploadObject(`${folder}/${filename}`, buffer, contentType);
  return assetUrl(folder, filename);
}

async function downloadAsset(folder, name) {
  if (!sb.configured()) throw new Error('Supabase Storage não configurado.');
  assertAssetPath(folder, name);
  return sb.downloadObject(`${folder}/${name}`);
}

async function listAssets(folder) {
  if (!sb.configured()) return [];
  if (!ASSET_FOLDERS.has(folder)) return [];
  const names = await sb.listObjects(folder);
  return names
    .filter((name) => !name.endsWith('/'))
    .sort((a, b) => (a === b ? 0 : a < b ? -1 : 1))
    .map((name) => ({ name, url: assetUrl(folder, name) }));
}

module.exports = {
  driver: 'supabase',
  PROJECT_ROOT,
  pepper: PEPPER,
  pepperValue,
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
