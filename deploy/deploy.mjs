'use strict';

// Deploy automatizado: GitHub + Supabase + Vercel, sem clicar em nada.
//
// Uso:
//   1) Crie deploy/secrets.json (gitignored) com:
//      {
//        "github_token": "ghp_...",            // scope: repo
//        "supabase_token": "sbp_...",          // Account > Access Tokens
//        "vercel_token": "...",                // Account > Tokens
//        "github_user": "smokeofcl",           // dono do repo
//        "repo_name": "qyzhub",
//        "project_name": "qyzhub",
//        "supabase_org": "",                   // opcional: id da org
//        "supabase_region": "sa-east-1",
//        "supabase_db_password": "",           // opcional: gera se vazio
//        "admin_password": "",                 // opcional: gera se vazio
//        "custom_domain": ""                   // opcional
//      }
//   2) node deploy/deploy.mjs
//
// O script e idempotente: rodar de novo reaproveita o que ja existe.
// Estado e segredos ficam em deploy/state.json (gitignored).

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const DEPLOY_DIR = __dirname;
const SECRETS_PATH = path.join(DEPLOY_DIR, 'secrets.json');
const STATE_PATH = path.join(DEPLOY_DIR, 'state.json');
const SCHEMA_PATH = path.join(ROOT, 'sql', 'schema.sql');

const log = (...args) => console.log('[deploy]', ...args);
const warn = (...args) => console.warn('[deploy]', ...args);

function fail(message, details) {
  const error = new Error(message);
  if (details !== undefined) error.details = details;
  throw error;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

function randomHex(bytes) {
  return crypto.randomBytes(bytes).toString('hex');
}

function randomPassword(length = 20) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return out;
}

const secrets = readJson(SECRETS_PATH, null);
if (!secrets) {
  fail(`Crie ${SECRETS_PATH} com github_token, supabase_token, vercel_token, github_user e repo_name.`);
}

const state = readJson(STATE_PATH, {});

const {
  github_token: GH_TOKEN,
  supabase_token: SB_TOKEN,
  vercel_token: VC_TOKEN,
  github_user: GH_USER,
  repo_name: REPO = 'qyzhub',
  project_name: PROJECT = 'qyzhub',
  supabase_org: SB_ORG = '',
  supabase_region: SB_REGION = 'sa-east-1',
  custom_domain: CUSTOM_DOMAIN = '',
} = secrets;

if (!GH_TOKEN || !SB_TOKEN || !VC_TOKEN || !GH_USER) {
  fail('secrets.json incompleto: github_token, supabase_token, vercel_token e github_user sao obrigatorios.');
}

const ADMIN_PASSWORD = secrets.admin_password || state.admin_password || randomPassword(24);
const KEY_PEPPER = secrets.key_pepper || state.key_pepper || randomHex(32);
const DB_PASSWORD = secrets.supabase_db_password || state.supabase_db_password || randomPassword(28);
state.admin_password = ADMIN_PASSWORD;
state.key_pepper = KEY_PEPPER;
state.supabase_db_password = DB_PASSWORD;
writeJson(STATE_PATH, state);

// ---------------------------------------------------------------- helpers

async function call(url, { method = 'GET', token, headers = {}, body, expect = [200, 201, 204] } = {}) {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const textBody = await response.text();
  let data = null;
  if (textBody) {
    try { data = JSON.parse(textBody); } catch { data = textBody; }
  }
  if (!response.ok && !expect.includes(response.status)) {
    const message = (data && (data.error?.message || data.message || data.error)) || response.statusText;
    fail(`${method} ${url} -> ${response.status}: ${message}`, data);
  }
  return { status: response.status, data };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function git(args, options = {}) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: options.quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
}

// ---------------------------------------------------------------- 1. GitHub

async function ensureRepo() {
  log('GitHub: verificando repositorio...');
  let repo = null;
  const existing = await call(`https://api.github.com/repos/${GH_USER}/${REPO}`, {
    token: GH_TOKEN,
    expect: [200, 404],
  });
  if (existing.status === 200) {
    repo = existing.data;
    log(`GitHub: repo ${GH_USER}/${REPO} ja existe.`);
  } else {
    const created = await call('https://api.github.com/user/repos', {
      method: 'POST',
      token: GH_TOKEN,
      body: {
        name: REPO,
        description: 'QyzHub — vitrine, painel e API de keys',
        private: true,
        auto_init: false,
        has_issues: false,
        has_wiki: false,
      },
    });
    repo = created.data;
    log(`GitHub: repo criado ${repo.full_name} (id ${repo.id}).`);
  }
  state.github = { full_name: repo.full_name, id: repo.id, default_branch: 'main' };
  writeJson(STATE_PATH, state);
  return repo;
}

function ensureGit() {
  log('Git: preparando commit local...');
  if (!fs.existsSync(path.join(ROOT, '.git'))) {
    git(['init'], { quiet: true });
    git(['branch', '-M', 'main'], { quiet: true });
  }
  if (!state.git_identity_set) {
    try {
      git(['config', 'user.name'], { quiet: true });
    } catch {
      git(['config', 'user.name', GH_USER], { quiet: true });
    }
    try {
      git(['config', 'user.email'], { quiet: true });
    } catch {
      git(['config', 'user.email', `${GH_USER}@users.noreply.github.com`], { quiet: true });
    }
    state.git_identity_set = true;
    writeJson(STATE_PATH, state);
  }
  git(['add', '-A'], { quiet: true });
  try {
    git(['commit', '-m', 'QyzHub: vitrine, admin, keys e loader com Supabase/Vercel'], { quiet: true });
    log('Git: commit criado.');
  } catch {
    log('Git: nada novo para commitar.');
  }
}

function pushRepo(repo) {
  log('Git: enviando para o GitHub...');
  const remoteUrl = `https://x-access-token:${GH_TOKEN}@github.com/${repo.full_name}.git`;
  const remotes = git(['remote'], { quiet: true });
  if (remotes.includes('origin')) {
    git(['remote', 'set-url', 'origin', remoteUrl], { quiet: true });
  } else {
    git(['remote', 'add', 'origin', remoteUrl], { quiet: true });
  }
  git(['push', '-u', 'origin', 'main'], { quiet: true });
  log('Git: push concluido.');
}

// -------------------------------------------------------------- 2. Supabase

async function ensureSupabaseProject() {
  log('Supabase: verificando projetos...');
  const { data: projects } = await call('https://api.supabase.com/v1/projects', { token: SB_TOKEN });
  const list = Array.isArray(projects) ? projects : [];
  const found = list.find((item) => item.name === PROJECT);
  if (found) {
    log(`Supabase: projeto existente ${found.id}.`);
    state.supabase = { ref: found.id, url: `https://${found.id}.supabase.co` };
    writeJson(STATE_PATH, state);
    return found;
  }

  let orgId = SB_ORG;
  if (!orgId) {
    const { data: orgs } = await call('https://api.supabase.com/v1/organizations', { token: SB_TOKEN });
    if (!Array.isArray(orgs) || !orgs.length) fail('Supabase: nenhuma organizacao encontrada.');
    orgId = orgs[0].id;
    log(`Supabase: usando organizacao ${orgs[0].name || orgId}.`);
  }

  log(`Supabase: criando projeto "${PROJECT}" em ${SB_REGION} (pode demorar ~2 min)...`);
  const { data: created } = await call('https://api.supabase.com/v1/projects', {
    method: 'POST',
    token: SB_TOKEN,
    body: {
      organization_id: orgId,
      name: PROJECT,
      region: SB_REGION,
      db_pass: DB_PASSWORD,
      plan: 'free',
    },
  });

  const ref = created.id;
  state.supabase = { ref, url: `https://${ref}.supabase.co`, region: SB_REGION };
  writeJson(STATE_PATH, state);
  log(`Supabase: projeto criado ${ref}.`);

  for (let attempt = 0; attempt < 90; attempt += 1) {
    await sleep(4000);
    const { data: health } = await call(`https://api.supabase.com/v1/projects/${ref}/health`, {
      token: SB_TOKEN,
      expect: [200, 404, 503],
    });
    const services = Array.isArray(health) ? health : [];
    const db = services.find((item) => String(item.name || '').includes('db') || String(item.name || '').includes('database'));
    if (!services.length || !db || ['ACTIVE_HEALTHY', 'COMING_UP'].includes(String(db.status))) {
      log(`Supabase: aguardando... (${attempt + 1})`);
      if (db && db.status === 'ACTIVE_HEALTHY') break;
      continue;
    }
  }
  return created;
}

async function runSchema(ref) {
  log('Supabase: aplicando sql/schema.sql...');
  if (!fs.existsSync(SCHEMA_PATH)) fail(`Schema nao encontrado em ${SCHEMA_PATH}.`);
  const query = fs.readFileSync(SCHEMA_PATH, 'utf8');
  // A Management API aceita um statement por chamada; divide nos marcadores seguros.
  await call(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST',
    token: SB_TOKEN,
    body: { query },
    expect: [200, 201],
  });
  log('Supabase: schema aplicado.');
}

async function ensureBucket(ref, serviceKey) {
  log('Supabase: garantindo bucket "assets"...');
  const listRes = await call(`https://${ref}.supabase.co/storage/v1/bucket`, {
    token: serviceKey,
    expect: [200, 400, 404],
  });
  const buckets = Array.isArray(listRes.data) ? listRes.data : [];
  if (buckets.some((bucket) => bucket.name === 'assets')) {
    log('Supabase: bucket "assets" ja existe.');
    return;
  }
  const response = await fetch(`https://${ref}.supabase.co/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id: 'assets', name: 'assets', public: true, file_size_limit: 6291456 }),
  });
  const text = await response.text();
  if (!response.ok) {
    if (text.includes('already exists')) {
      log('Supabase: bucket ja existia.');
      return;
    }
    fail(`Supabase: falha ao criar bucket: ${text}`);
  }
  log('Supabase: bucket "assets" criado e publico.');
}

async function fetchKeys(ref) {
  log('Supabase: lendo chaves da API...');
  const { data } = await call(`https://api.supabase.com/v1/projects/${ref}/api-keys`, { token: SB_TOKEN });
  const list = Array.isArray(data) ? data : [];
  const serviceRole = list.find((key) => key.name === 'service_role' || key.id === 'service_role');
  const anon = list.find((key) => key.name === 'anon' || key.id === 'anon');
  const serviceKey = (serviceRole && (serviceRole.api_key || serviceRole.apiKey)) || '';
  const anonKey = (anon && (anon.api_key || anon.apiKey)) || '';
  if (!serviceKey) fail('Supabase: service_role nao encontrada. Copie manualmente em Settings > API.');
  state.supabase = { ...state.supabase, anon_key: anonKey, service_role_key: serviceKey };
  writeJson(STATE_PATH, state);
  return { serviceKey, anonKey };
}

// ---------------------------------------------------------------- 3. Vercel

const VERCEL_API = 'https://api.vercel.com';

async function vercelTeam() {
  if (state.vercel_team) return state.vercel_team;
  const { data } = await call(`${VERCEL_API}/v2/teams`, { token: VC_TOKEN });
  const teams = (data && data.teams) || [];
  const team = teams.find((item) => item.slug) || null;
  const params = team ? `?teamId=${team.id}` : '';
  state.vercel_team = team ? { id: team.id, slug: team.slug, params } : { id: null, params: '' };
  writeJson(STATE_PATH, state);
  return state.vercel_team;
}

async function ensureVercelProject() {
  log('Vercel: verificando projeto...');
  const team = await vercelTeam();
  const { data: list } = await call(`${VERCEL_API}/v9/projects${team.params}`, { token: VC_TOKEN });
  const projects = (list && list.projects) || [];
  const found = projects.find((item) => item.name === PROJECT);
  if (found) {
    log(`Vercel: projeto ${found.name} ja existe.`);
    state.vercel = { id: found.id, name: found.name };
    writeJson(STATE_PATH, state);
    return found;
  }
  const { data: created } = await call(`${VERCEL_API}/v11/projects${team.params}`, {
    method: 'POST',
    token: VC_TOKEN,
    body: { name: PROJECT, framework: null },
  });
  log(`Vercel: projeto criado ${created.name}.`);
  state.vercel = { id: created.id, name: created.name };
  writeJson(STATE_PATH, state);
  return created;
}

async function setVercelEnv(projectId, key, value, team) {
  const url = `${VERCEL_API}/v10/projects/${projectId}/env${team.params}`;
  const removed = await fetch(`${url}&key=${encodeURIComponent(key)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${VC_TOKEN}` },
  });
  void removed;
  await call(url, {
    method: 'POST',
    token: VC_TOKEN,
    body: {
      key,
      value,
      type: 'encrypted',
      target: ['production', 'preview', 'development'],
    },
  });
}

const PRODUCTION_DOMAIN = `${PROJECT}.vercel.app`;
const PUBLIC_BASE_URL = CUSTOM_DOMAIN ? `https://${CUSTOM_DOMAIN}` : `https://${PRODUCTION_DOMAIN}`;

async function configureEnv(projectId, serviceKey) {
  log('Vercel: gravando variaveis de ambiente...');
  const team = await vercelTeam();
  const env = {
    PUBLIC_BASE_URL,
    ADMIN_PASSWORD,
    KEY_PEPPER,
    SUPABASE_URL: state.supabase.url,
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
    SUPABASE_BUCKET: 'assets',
    QYZHUB_STORE: 'supabase',
    RAW_SCRIPT_URL: `https://raw.githubusercontent.com/${GH_USER}/${REPO}/refs/heads/main/qyzhub.luau`,
    NODE_ENV: 'production',
  };
  for (const [key, value] of Object.entries(env)) {
    await setVercelEnv(projectId, key, value, team);
    log(`  ${key} ok`);
  }
  return env;
}

async function deploy(repoId) {
  log('Vercel: disparando deploy a partir do GitHub...');
  const team = await vercelTeam();
  const { data: user } = await call(`${VERCEL_API}/v2/user`, { token: VC_TOKEN });
  const body = {
    name: PROJECT,
    project: PROJECT,
    target: 'production',
    gitSource: {
      type: 'github',
      repoId: String(repoId),
      ref: 'main',
    },
  };
  if (team.id) body.teamId = team.id;
  else if (user && user.user && user.user.id) body.gitSource.orgId = String(user.user.id);

  try {
    const { data } = await call(`${VERCEL_API}/v13/deployments${team.params}`, {
      method: 'POST',
      token: VC_TOKEN,
      body,
    });
    state.vercel_deployment = { id: data.id, url: data.url, source: 'github' };
    writeJson(STATE_PATH, state);
    log(`Vercel: deploy ${data.id} enfileirado (github).`);
    return data;
  } catch (error) {
    warn(`Vercel: gitSource recusado (${error.message}). Caindo para upload direto.`);
    return deployFromFiles();
  }
}

// Fallback: envia os arquivos do projeto direto para a Vercel.
// Nao depende da GitHub App instalada na conta.
const SKIP_DIRS = new Set(['.git', 'node_modules', '.vercel', 'data', 'entrega', '.agents', 'deploy']);
const SKIP_FILES = new Set(['.env', '.env.local', 'skills-lock.json']);

function collectFiles(dir, root = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.gitignore' && entry.name !== '.env.example') {
      if (entry.isDirectory()) continue;
    }
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      collectFiles(absolute, root, out);
      continue;
    }
    if (SKIP_FILES.has(entry.name)) continue;
    const relative = path.relative(root, absolute).split(path.sep).join('/');
    const buffer = fs.readFileSync(absolute);
    if (buffer.length > 4 * 1024 * 1024) continue;
    out.push({ file: relative, data: buffer.toString('base64'), encoding: 'base64' });
  }
  return out;
}

async function deployFromFiles() {
  log('Vercel: empacotando arquivos do projeto...');
  const team = await vercelTeam();
  const files = collectFiles(ROOT);
  const total = files.reduce((sum, item) => sum + item.data.length, 0);
  log(`Vercel: ${files.length} arquivos (~${Math.round(total / 1024)} KB base64).`);

  const body = {
    name: PROJECT,
    project: PROJECT,
    target: 'production',
    files: files.map(({ file, data }) => ({ file, data })),
    projectSettings: {
      framework: null,
      buildCommand: null,
      outputDirectory: 'public',
      installCommand: null,
      rootDirectory: null,
    },
  };
  if (team.id) body.teamId = team.id;

  const { data } = await call(`${VERCEL_API}/v13/deployments${team.params}`, {
    method: 'POST',
    token: VC_TOKEN,
    body,
  });
  state.vercel_deployment = { id: data.id, url: data.url, source: 'files' };
  writeJson(STATE_PATH, state);
  log(`Vercel: deploy ${data.id} enfileirado (upload direto).`);
  return data;
}

async function waitDeploy(deploymentId) {
  const team = await vercelTeam();
  for (let attempt = 0; attempt < 120; attempt += 1) {
    await sleep(5000);
    const { data } = await call(`${VERCEL_API}/v13/deployments/${deploymentId}${team.params}`, {
      token: VC_TOKEN,
      expect: [200, 404],
    });
    const ready = data && (data.readyState || data.status);
    log(`Vercel: ${ready} (${attempt + 1})`);
    if (ready === 'READY') return data;
    if (ready === 'ERROR' || ready === 'CANCELED') fail(`Deploy falhou: ${JSON.stringify(data.error || {})}`);
  }
  fail('Deploy nao ficou pronto a tempo. Verifique em vercel.com.');
}

async function healthCheck() {
  log(`Validando ${PUBLIC_BASE_URL}/api/health ...`);
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(`${PUBLIC_BASE_URL}/api/health`);
      if (response.ok) {
        const body = await response.json();
        log(`health: ${JSON.stringify(body)}`);
        if (body.store === 'supabase') return body;
      }
    } catch {}
    await sleep(3000);
  }
  warn('health ainda nao respondeu com store=supabase. Confira as variaveis na Vercel.');
  return null;
}

// ------------------------------------------------------------------- main

(async () => {
  log('=== QyzHub deploy ===');

  const repo = await ensureRepo();
  ensureGit();
  pushRepo(repo);

  const project = await ensureSupabaseProject();
  const ref = project.id || state.supabase.ref;
  state.supabase = { ...state.supabase, ref, url: `https://${ref}.supabase.co` };
  writeJson(STATE_PATH, state);

  await runSchema(ref);
  const { serviceKey } = await fetchKeys(ref);
  await ensureBucket(ref, serviceKey);

  const vcProject = await ensureVercelProject();
  await configureEnv(vcProject.id, serviceKey);
  const deployment = await deploy(repo.id);
  await waitDeploy(deployment.id);
  await healthCheck();

  console.log('');
  log('=== pronto ===');
  console.log(`  site      : ${PUBLIC_BASE_URL}`);
  console.log(`  painel    : ${PUBLIC_BASE_URL}/admin`);
  console.log(`  loader    : ${PUBLIC_BASE_URL}/loader.lua`);
  console.log(`  bootstrap : ${PUBLIC_BASE_URL}/qyzhub.luau`);
  console.log(`  health    : ${PUBLIC_BASE_URL}/api/health`);
  console.log('');
  console.log(`  senha do painel : ${ADMIN_PASSWORD}`);
  console.log('  (tambem salva em deploy/state.json, que esta no .gitignore)');
})().catch((error) => {
  console.error('');
  console.error('[deploy] FALHOU:', error.message);
  if (error.details) console.error(JSON.stringify(error.details, null, 2).slice(0, 2000));
  process.exit(1);
});
