'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 0) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnvFile();

const store = require('./lib/store');
const assets = require('./lib/assets');
const sec = require('./lib/security');

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || `http://${HOST}:${PORT}`).replace(/\/$/, '');
const ADMIN_PASSWORD_HASH = sec.hashPassword(process.env.ADMIN_PASSWORD || 'qyzhub-local');
const SESSION_TTL = 8 * 3600;
const RATE_WINDOW_SECONDS = 600;
const RATE_MAX_ATTEMPTS = 12;
const IS_PROD = process.env.NODE_ENV === 'production';
const FORCE_HTTPS = process.env.FORCE_HTTPS === 'true';
const LOADER_MESSAGE = 'QyzHub disponível a todo Roblox';
const BOOTSTRAP_DIR = path.join(store.PROJECT_ROOT, 'bootstrap');
const ON_VERCEL = Boolean(process.env.VERCEL);

const PUBLIC_DIR = path.join(store.PROJECT_ROOT, 'public');
const IMAGES_DIR = path.join(PUBLIC_DIR, 'assets', 'images');
const UPLOADS_DIR = path.join(PUBLIC_DIR, 'assets', 'uploads');

// Script embutido no deploy (api/hub-data.js). Require estatico para o
// bundler da Vercel incluir o arquivo na funcao.
let HUB_DEPLOY = null;
try {
  HUB_DEPLOY = require('./api/hub-data');
} catch {
  HUB_DEPLOY = null;
}

// Serve quando o banco ainda nao recebeu o upload pelo painel,
// ou quando ele e mais novo que o banco.
function lerScriptDoDeploy() {
  if (!HUB_DEPLOY || typeof HUB_DEPLOY.content !== 'string' || !HUB_DEPLOY.content.trim()) {
    return null;
  }
  return {
    version: String(HUB_DEPLOY.version || 'repo'),
    content: HUB_DEPLOY.content,
    created_at: String(HUB_DEPLOY.built_at || ''),
    origem: 'deploy',
  };
}

// O mais novo vence: upload do painel maior que o build do deploy, senao o deploy.
function escolherScript(doBanco, doDeploy) {
  if (!doBanco) return doDeploy;
  if (!doDeploy) return doBanco;
  const tempoBanco = Date.parse(doBanco.created_at || 0) || 0;
  const tempoDeploy = Date.parse(doDeploy.created_at || 0) || 0;
  return tempoBanco >= tempoDeploy ? { ...doBanco, origem: 'banco' } : doDeploy;
}
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.svg']);
try {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
} catch {
  // Na Vercel o filesystem é somente leitura; uploads vão para o Supabase Storage.
}

const UPLOAD_TYPES = {
  'image/png': { ext: '.png', test: (buffer) => buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/jpeg': { ext: '.jpg', test: (buffer) => buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff },
  'image/webp': { ext: '.webp', test: (buffer) => buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP' },
  'image/gif': { ext: '.gif', test: (buffer) => ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii')) },
};

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const ASSET_FOLDERS = new Set(['uploads', 'logo', 'banner', 'games', 'dashboard', 'float']);
const SINGLETON_FOLDERS = new Set(['logo', 'banner', 'dashboard', 'float']);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.lua': 'text/plain; charset=utf-8',
  '.luau': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  const body = String(text);
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendError(res, status, message, details) {
  sendJson(res, status, { ok: false, error: message, ...(details ? { details: String(details) } : {}) });
}

function securityHeaders(req) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'geolocation=(), microphone=(), camera=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join('; '),
  };
  if (requestIsHttps(req)) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  return headers;
}

function applySecurityHeaders(req, res) {
  for (const [key, value] of Object.entries(securityHeaders(req))) {
    res.setHeader(key, value);
  }
}

function requestIsHttps(req) {
  if (req.socket && req.socket.encrypted) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

async function rateLimit(req, res, bucket, max, windowSeconds) {
  const ip = clientIp(req);
  const result = await store.consumeRate(bucket, ip, max, windowSeconds);
  if (!result.allowed) {
    res.setHeader('Retry-After', String(windowSeconds));
    sendJson(res, 429, {
      ok: false,
      error: 'Muitas requisições. Tente novamente em instantes.',
      reason: 'rate_limited',
    });
    return false;
  }
  return true;
}

function safeUrl(value, fallback = '#contato') {
  const raw = String(value ?? '').trim().slice(0, 500);
  if (!raw) return fallback;
  if (raw.startsWith('#') || raw.startsWith('/')) return raw;
  if (/^https:\/\//i.test(raw)) return raw;
  return fallback;
}

function safeImagePath(value) {
  const raw = String(value ?? '').trim().slice(0, 500);
  if (!raw) return '';
  if (raw.startsWith('/assets/')) return raw;
  if (/^\/api\/asset(\?path=|\/)/i.test(raw)) return raw;
  if (/^https:\/\//i.test(raw)) return raw;
  return '';
}

function readBody(req, limitBytes = 4 * 1024 * 1024) {
  if (req.body !== undefined && req.body !== null) {
    // Vercel já entrega o corpo parseado quando o content-type é JSON.
    return Promise.resolve(typeof req.body === 'string' ? safeParse(req.body) : req.body);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('Corpo da requisição grande demais.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        resolve(safeParse(raw));
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function safeParse(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('JSON inválido.');
  }
}

function readRawBody(req, limitBytes = MAX_UPLOAD_BYTES) {
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body);
  if (typeof req.body === 'string') return Promise.resolve(Buffer.from(req.body, 'binary'));
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('A imagem passa de 4 MB.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    out[key] = decodeURIComponent(value);
  }
  return out;
}

function requestOrigin(req) {
  const host = req.headers.host || `${HOST}:${PORT}`;
  const proto = (req.headers['x-forwarded-proto'] || (req.socket && req.socket.encrypted ? 'https' : 'http')).split(',')[0];
  return `${proto}://${host}`;
}

function originAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  return origin === requestOrigin(req) || origin === PUBLIC_BASE_URL;
}

async function isAdmin(req) {
  return store.sessionExists(parseCookies(req).qyzhub_session);
}

async function requireAdminApi(req, res) {
  const token = parseCookies(req).qyzhub_session;
  if (!(await store.sessionExists(token))) {
    sendError(res, 401, 'Sessão administrativa inválida.');
    return false;
  }
  if (!originAllowed(req)) {
    sendError(res, 403, 'Origem não permitida.');
    return false;
  }
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    const provided = req.headers['x-csrf-token'];
    if (!sec.csrfValid(store.pepper, token, provided)) {
      sendError(res, 403, 'Token CSRF inválido.');
      return false;
    }
  }
  return true;
}

function setSessionCookie(req, res, token) {
  const parts = [
    `qyzhub_session=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${SESSION_TTL}`,
    'HttpOnly',
    'SameSite=Strict',
  ];
  if (requestOrigin(req).startsWith('https://')) parts.push('Secure');
  const existing = res.getHeader('Set-Cookie');
  const list = Array.isArray(existing) ? existing : existing ? [existing] : [];
  res.setHeader('Set-Cookie', [...list, parts.join('; ')]);
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'qyzhub_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict');
}

function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function serializeTags(value) {
  if (Array.isArray(value)) return JSON.stringify(value.map(String).slice(0, 12));
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return JSON.stringify(parsed.map(String).slice(0, 12));
    } catch {
      return JSON.stringify(value.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 12));
    }
  }
  return '[]';
}

function serializeFeatures(value) {
  if (Array.isArray(value)) return JSON.stringify(value.map(String).slice(0, 12));
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return JSON.stringify(parsed.map(String).slice(0, 12));
    } catch {
      return JSON.stringify(value.split('\n').map((item) => item.trim()).filter(Boolean).slice(0, 12));
    }
  }
  return '[]';
}

function bool(value, fallback = false) {
  if (value === undefined) return fallback;
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'on';
}

function text(value, fallback = '', max = 20000) {
  return String(value ?? fallback).slice(0, max);
}

function dateAfter(days) {
  return new Date(Date.now() + days * 24 * 3600 * 1000).toISOString();
}

function loaderTemplate() {
  return `-- QyzHub loader — o script original nao fica publico.
-- Uso: loadstring(game:HttpGet("${PUBLIC_BASE_URL}/loader.lua"))()("SUA-KEY", game:GetService("Players").LocalPlayer.UserId)

local CONFIG = {
  endpoint = "${PUBLIC_BASE_URL}/api/loader/validate",
  message = "${LOADER_MESSAGE}",
}

local HttpService = game:GetService("HttpService")

local function post(url, body)
  local headers = { ["Content-Type"] = "application/json" }
  if syn and syn.request then
    return syn.request({ Url = url, Method = "POST", Body = body, Headers = headers })
  elseif request then
    return request({ Url = url, Method = "POST", Body = body, Headers = headers })
  elseif http_request then
    return http_request({ Url = url, Method = "POST", Body = body, Headers = headers })
  end
  return HttpService:PostAsync(url, body, Enum.HttpContentType.ApplicationJson)
end

local B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
local function decodeBase64(data)
  data = string.gsub(data, '[^' .. B64 .. '=]', '')
  return (data:gsub('.', function(x)
    if x == '=' then return '' end
    local r, f = '', (B64:find(x) - 1)
    for i = 6, 1, -1 do
      r = r .. (f % 2^i - f % 2^(i-1) > 0 and '1' or '0')
    end
    return r
  end):gsub('%d%d%d?%d?%d?%d?%d?%d?', function(x)
    if #x < 8 then return '' end
    local c = 0
    for i = 1, 8 do c = c + (x:sub(i,i) == '1' and 2^(8-i) or 0) end
    return string.char(c)
  end))
end

local function run(key, identity)
  key = tostring(key or '')
  identity = tostring(identity or game:GetService("Players").LocalPlayer.UserId)
  if key == '' then
    warn(CONFIG.message)
    return false
  end

  local body = HttpService:JSONEncode({ key = key, identity = identity })
  local ok, response = pcall(function()
    return post(CONFIG.endpoint, body)
  end)

  if not ok or not response then
    warn('QyzHub: não foi possível contatar a API de keys.')
    return false
  end

  local payload = nil
  pcall(function() payload = HttpService:JSONDecode(response.Body or response.body or '') end)

  if not payload or not payload.ok then
    warn((payload and payload.message) or 'QyzHub: key inválida ou expirada.')
    return false
  end

  if payload.encoding ~= 'base64' or type(payload.script) ~= 'string' then
    warn('QyzHub: resposta de script inválida.')
    return false
  end

  local source = decodeBase64(payload.script)
  local fn, err = loadstring(source)
  if not fn then
    warn('QyzHub: falha ao carregar versão ' .. tostring(payload.version) .. ': ' .. tostring(err))
    return false
  end

  print(CONFIG.message .. ' [versão ' .. tostring(payload.version) .. ']')
  fn()
  return true
end

return run
`;
}

// O bootstrap e o unico arquivo Lua que pode ficar publico.
// Ele nao carrega o script original: pede a key, valida na API, recebe o payload.
// A URL da API e injetada aqui para o raw do GitHub apontar para o host certo.
function bootstrapSource() {
  let source;
  try {
    // Na Vercel, arquivos fora de api/ e public/ nao entram no bundle.
    source = require('./api/bootstrap-data');
  } catch {
    const file = path.join(BOOTSTRAP_DIR, 'qyzhub.luau');
    if (!fs.existsSync(file)) return null;
    source = fs.readFileSync(file, 'utf8');
  }
  const target = `${PUBLIC_BASE_URL}/api/loader/validate`;
  // O arquivo versionado ja traz a URL de producao para o raw do GitHub funcionar;
  // aqui trocamos pelo host deste deploy (local ou outro dominio).
  return source
    .replace('__QYZHUB_API__', target)
    .replace('https://qyzhub.vercel.app/api/loader/validate', target);
}

function entryUrl() {
  // O bootstrap serve neste host; um RAW_SCRIPT_URL de repo privado devolve 404.
  return `${PUBLIC_BASE_URL}/qyzhub.luau`;
}

function entrySnippet() {
  return `loadstring(game:HttpGet("${entryUrl()}"))()`;
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendError(res, 405, 'Método não permitido.');
  }
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return sendError(res, 400, 'Caminho inválido.');
  }
  if (decoded === '/' || decoded === '') decoded = '/index.html';
  const resolved = path.resolve(PUBLIC_DIR, `.${decoded}`);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep)) return sendError(res, 403, 'Caminho fora da raiz pública.');
  let filePath = resolved;
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    if (decoded === '/admin' || decoded === '/admin/') filePath = path.join(PUBLIC_DIR, 'admin.html');
    else return sendError(res, 404, 'Arquivo não encontrado.');
  }
  const ext = path.extname(filePath).toLowerCase();
  const body = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

async function handleApi(req, res, pathname) {
  const method = req.method || 'GET';

  if (pathname === '/api/health' && method === 'GET') {
    return sendJson(res, 200, {
      ok: true,
      service: 'qyzhub',
      store: store.driver,
      time: store.nowIso(),
    });
  }

  if (pathname === '/api/version' && method === 'GET') {
    const deploy = lerScriptDoDeploy();
    return sendJson(res, 200, {
      ok: true,
      deploy: deploy
        ? {
            version: deploy.version,
            built_at: deploy.created_at,
            size: deploy.content.length,
          }
        : null,
      time: store.nowIso(),
    });
  }

  if (pathname === '/api/diag' && method === 'GET') {
    const diag = {};
    const probes = [
      ['settings', () => store.settings()],
      ['games', () => store.games()],
      ['events', () => store.events(1)],
      ['attempts', () => store.logAttempt('diag', '', false, 'diag')],
      ['sessions', () => store.createSession('diag-token', 60)],
      ['rate', () => store.consumeRate('diag', '127.0.0.1', 5, 10)],
    ];
    for (const [name, probe] of probes) {
      try { await probe(); diag[name] = 'ok'; } catch (error) { diag[name] = String(error.message || error); }
    }
    return sendJson(res, 200, { ok: true, diag, env: {
      url: Boolean(process.env.SUPABASE_URL), key: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      pepper: Boolean(process.env.KEY_PEPPER), base: process.env.PUBLIC_BASE_URL || '',
    } });
  }

  if (pathname === '/api/site' && method === 'GET') {
    const loaderUrl = `${PUBLIC_BASE_URL}/loader.lua`;
    const loaderSnippet = `loadstring(game:HttpGet("${loaderUrl}"))()("SUA-KEY", game:GetService("Players").LocalPlayer.UserId)`;
    const payload = await store.publicPayload();
    return sendJson(res, 200, {
      ok: true,
      ...payload,
      loader_url: loaderUrl,
      loader_snippet: loaderSnippet,
      entry_url: entryUrl(),
      entry_snippet: entrySnippet(),
    });
  }

  if (pathname === '/api/assets' && method === 'GET') {
    const [logos, banners, games, dashboards, floats] = await Promise.all([
      assets.listAssets('logo'),
      assets.listAssets('banner'),
      assets.listAssets('games'),
      assets.listAssets('dashboard'),
      assets.listAssets('float'),
    ]);
    return sendJson(res, 200, {
      ok: true,
      logo: logos.length ? logos[logos.length - 1] : null,
      banner: banners.length ? banners[banners.length - 1] : null,
      dashboard: dashboards.length ? dashboards[dashboards.length - 1] : null,
      float: floats.length ? floats[floats.length - 1] : null,
      games,
      logos,
      banners,
      dashboards,
      floats,
    });
  }

  if ((pathname === '/api/asset' || pathname.startsWith('/api/asset/')) && method === 'GET') {
    let folder = '';
    let name = '';
    let objectPath = '';
    if (pathname.startsWith('/api/asset/')) {
      // Caminho em segmentos: a Vercel preserva o path mesmo quando engole a query.
      const segmentos = pathname.slice('/api/asset/'.length).replace(/\/$/, '').split('/');
      if (segmentos.length === 2) {
        try {
          folder = decodeURIComponent(segmentos[0]);
          name = decodeURIComponent(segmentos[1]);
        } catch {
          folder = '';
          name = '';
        }
        objectPath = `${folder}/${name}`;
      }
    } else {
      const requestUrl = new URL(req.url || '/', requestOrigin(req));
      objectPath = requestUrl.searchParams.get('path') || '';
      const parts = objectPath.split('/');
      folder = parts[0] || '';
      name = parts[1] || '';
      if (parts.length !== 2) { folder = ''; name = ''; }
    }
    if (!folder || !name || !ASSET_FOLDERS.has(folder) || name.includes('..')
      || name.includes('/') || name.includes('\\')) {
      return sendError(res, 404, 'Caminho de imagem inválido.', objectPath);
    }
    try {
      const asset = await assets.downloadAsset(folder, name);
      if (!asset) return sendError(res, 404, 'Imagem não encontrada no build.', objectPath);
      const contentType = asset.contentType || MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
      // Nome de upload carrega timestamp + hash: conteudo e imutavel de fato.
      // Nome legado pode ser sobrescrito, entao revalida sempre.
      const versionado = /(^|[/~-])img-\d{10,}-[0-9a-f]{8,}\.[a-z0-9]+$/i.test(name);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': asset.body.length,
        'Cache-Control': versionado
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=0, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(asset.body);
    } catch (error) {
      return sendError(res, 404, 'Imagem não encontrada.', error.message);
    }
  }

  if (pathname === '/api/loader/validate' && method === 'POST') {
    if (!originAllowed(req)) return sendError(res, 403, 'Origem não permitida.');
    const ip = clientIp(req);
    if (await store.recentAttempts(ip, RATE_WINDOW_SECONDS) >= RATE_MAX_ATTEMPTS) {
      return sendJson(res, 429, {
        ok: false,
        message: 'Muitas tentativas. Aguarde alguns minutos.',
        reason: 'rate_limited',
      });
    }

    let body;
    try {
      body = await readBody(req, 64 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }

    const keyInput = text(body.key, '', 128);
    const identity = text(body.identity, '', 256);
    const digest = sec.keyDigest(store.pepper, keyInput);
    const row = await store.findKeyByDigest(digest);
    const hint = sec.maskKey(keyInput);

    if (!row) {
      await store.logAttempt(ip, hint, false, 'not_found');
      return sendJson(res, 200, { ok: false, message: 'Key inválida.', reason: 'invalid_key' });
    }
    if (row.banned) {
      await store.logAttempt(ip, hint, false, 'banned');
      return sendJson(res, 200, { ok: false, message: 'Key banida.', reason: 'banned' });
    }
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      await store.logAttempt(ip, hint, false, 'expired');
      return sendJson(res, 200, { ok: false, message: 'Key expirada.', reason: 'expired' });
    }
    if ((row.identity_mode === 'roblox' || row.identity_mode === 'hwid') && row.identity_value) {
      if (sec.normalizeKey(identity) !== sec.normalizeKey(row.identity_value)) {
        await store.logAttempt(ip, hint, false, 'identity_mismatch');
        return sendJson(res, 200, {
          ok: false,
          message: 'Esta key está vinculada a outro usuário.',
          reason: 'identity_mismatch',
        });
      }
    }
    if (row.max_uses > 0 && row.uses >= row.max_uses) {
      await store.logAttempt(ip, hint, false, 'uses_exhausted');
      return sendJson(res, 200, {
        ok: false,
        message: 'Limite de usos desta key foi atingido.',
        reason: 'uses_exhausted',
      });
    }

    const script = escolherScript(await store.activeScript(), lerScriptDoDeploy());
    if (!script) {
      await store.logAttempt(ip, hint, false, 'no_script');
      return sendJson(res, 200, {
        ok: false,
        message: 'Nenhuma versão do script publicada.',
        reason: 'no_script',
      });
    }

    await store.consumeKeyUse(row.id);
    await store.logAttempt(ip, hint, true, 'ok');
    await store.logEvent('loader_success', `Key ${hint} validada para ${identity || 'sem identidade'}`, ip);

    return sendJson(res, 200, {
      ok: true,
      message: LOADER_MESSAGE,
      version: script.version,
      encoding: 'base64',
      script: Buffer.from(script.content, 'utf8').toString('base64'),
      expires_at: row.expires_at,
    });
  }

  if (pathname === '/api/admin/check' && method === 'GET') {
    const token = parseCookies(req).qyzhub_session;
    const authenticated = await store.sessionExists(token);
    return sendJson(res, 200, {
      ok: true,
      authenticated,
      csrfToken: authenticated ? sec.csrfToken(store.pepper, token) : '',
    });
  }

  if (pathname === '/api/admin/login' && method === 'POST') {
    if (!originAllowed(req)) return sendError(res, 403, 'Origem não permitida.');
    if (!(await rateLimit(req, res, 'login', 8, 600))) return;
    let body;
    try {
      body = await readBody(req, 16 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }
    if (!sec.verifyPassword(text(body.password, '', 256), ADMIN_PASSWORD_HASH)) {
      await store.logEvent('login_failed', 'Tentativa de login administrativo falhou.', clientIp(req));
      return sendError(res, 401, 'Senha incorreta.');
    }
    const token = sec.createSessionToken();
    await store.createSession(token, SESSION_TTL);
    setSessionCookie(req, res, token);
    await store.logEvent('login_ok', 'Login administrativo realizado.', clientIp(req));
    return sendJson(res, 200, {
      ok: true,
      authenticated: true,
      csrfToken: sec.csrfToken(store.pepper, token),
    });
  }

  if (pathname === '/api/admin/logout' && method === 'POST') {
    const token = parseCookies(req).qyzhub_session;
    if (token && (await store.sessionExists(token)) && !sec.csrfValid(store.pepper, token, req.headers['x-csrf-token'])) {
      return sendError(res, 403, 'Token CSRF inválido.');
    }
    clearSessionCookie(res);
    await store.deleteSession(token);
    return sendJson(res, 200, { ok: true });
  }

  if (!pathname.startsWith('/api/admin/')) return sendError(res, 404, 'Rota não encontrada.');
  if (!(await requireAdminApi(req, res))) return;
  if (!(await rateLimit(req, res, 'admin', 240, 60))) return;

  if (pathname === '/api/admin/bootstrap' && method === 'GET') {
    const deployScript = lerScriptDoDeploy();
    return sendJson(res, 200, {
      ok: true,
      ...(await store.adminPayload()),
      entry_url: entryUrl(),
      entry_snippet: entrySnippet(),
      deploy_script: deployScript
        ? {
            version: deployScript.version,
            created_at: deployScript.created_at,
            size: deployScript.content.length,
          }
        : null,
    });
  }

  if (pathname === '/api/admin/upload' && method === 'POST') {
    const contentTypeHeader = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    let buffer;
    let mimeType;
    let folder;

    if (/^image\//.test(contentTypeHeader)) {
      // Envio binário: evita o limite de corpo JSON do Vercel e o overhead do base64.
      if (!UPLOAD_TYPES[contentTypeHeader]) {
        return sendError(res, 400, 'Envie uma imagem PNG, JPG, WEBP ou GIF.');
      }
      try {
        buffer = await readRawBody(req);
      } catch (error) {
        return sendError(res, 400, error.message);
      }
      mimeType = contentTypeHeader;
      folder = String(req.headers['x-upload-folder'] || 'uploads').trim().toLowerCase();
    } else {
      // Compatibilidade com clientes antigos que enviavam data URL em JSON.
      let body;
      try {
        body = await readBody(req, 9 * 1024 * 1024);
      } catch (error) {
        return sendError(res, 400, error.message);
      }
      const raw = String(body.data ?? '');
      const match = raw.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/);
      if (!match) return sendError(res, 400, 'Envie uma imagem PNG, JPG, WEBP ou GIF.');
      mimeType = match[1];
      buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
      folder = String(body.folder ?? 'uploads').trim().toLowerCase();
    }

    const type = UPLOAD_TYPES[mimeType];
    if (!type || !buffer.length) return sendError(res, 400, 'Imagem inválida.');
    if (buffer.length > MAX_UPLOAD_BYTES) return sendError(res, 413, 'A imagem passa de 4 MB.');
    if (!type.test(buffer)) return sendError(res, 400, 'O conteúdo do arquivo não corresponde ao formato.');
    if (!ASSET_FOLDERS.has(folder)) folder = 'uploads';
    // O "~" ordena depois de qualquer nome comum: o envio mais novo vira o escolhido.
    const prefix = SINGLETON_FOLDERS.has(folder) ? '~' : '';
    const filename = `${prefix}img-${Date.now()}-${sec.sha256(buffer).slice(0, 12)}${type.ext}`;

    let url;
    try {
      url = await assets.uploadAsset(filename, buffer, mimeType, folder);
    } catch (error) {
      return sendError(res, 502, 'Falha ao salvar a imagem.', error.message);
    }

    await store.logEvent('asset_upload', `Imagem ${filename} enviada.`, clientIp(req));
    return sendJson(res, 201, {
      ok: true,
      url,
      name: filename,
      folder,
      version: filename,
      size: buffer.length,
    });
  }

  if (pathname === '/api/admin/settings' && method === 'PUT') {
    let body;
    try {
      body = await readBody(req, 256 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }
    const fields = {
      home_eyebrow: text(body.home_eyebrow, '', 120),
      home_title: text(body.home_title, '', 240),
      home_description: text(body.home_description, '', 1200),
      stats_json: JSON.stringify(Array.isArray(body.stats) ? body.stats.slice(0, 6).map((item) => ({
        value: text(item?.value, '', 40),
        label: text(item?.label, '', 80),
      })) : []),
      about_title: text(body.about_title, '', 240),
      about_description: text(body.about_description, '', 1200),
      pricing_title: text(body.pricing_title, '', 240),
      pricing_description: text(body.pricing_description, '', 1200),
      contact_url: safeUrl(body.contact_url, '#contato'),
      contact_label: text(body.contact_label, 'Falar no Discord', 120),
      footer_text: text(body.footer_text, '', 300),
    };
    const settings = await store.updateSettings(fields);
    await store.logEvent('settings_update', 'Textos e estatísticas atualizados.', clientIp(req));
    return sendJson(res, 200, { ok: true, settings });
  }

  if (pathname === '/api/admin/games' && method === 'POST') {
    let body;
    try {
      body = await readBody(req, 256 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }
    const title = text(body.title, '', 120).trim();
    if (!title) return sendError(res, 400, 'Informe o título do jogo.');
    const id = await store.createGame({
      title,
      description: text(body.description, '', 800),
      image_url: safeImagePath(body.image_url),
      logo_url: safeImagePath(body.logo_url),
      detail_title: text(body.detail_title, '', 120),
      detail_description: text(body.detail_description, '', 4000),
      script_snippet: text(body.script_snippet, '', 20000),
      tags: JSON.parse(serializeTags(body.tags)),
      active: bool(body.active, true),
      position: sec.clampInt(body.position, 0, 9999, 999),
    });
    return sendJson(res, 201, { ok: true, id, games: await store.games({ includeInactive: true }) });
  }

  const gameMatch = pathname.match(/^\/api\/admin\/games\/(\d+)$/);
  if (gameMatch && (method === 'PUT' || method === 'DELETE')) {
    const id = Number(gameMatch[1]);
    if (method === 'DELETE') {
      await store.deleteGame(id);
      return sendJson(res, 200, { ok: true, games: await store.games({ includeInactive: true }) });
    }
    let body;
    try {
      body = await readBody(req, 256 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }
    const existing = (await store.games({ includeInactive: true })).find((game) => Number(game.id) === id);
    if (!existing) return sendError(res, 404, 'Jogo não encontrado.');
    await store.updateGame(id, {
      title: text(body.title, '', 120),
      description: text(body.description, '', 800),
      image_url: safeImagePath(body.image_url),
      logo_url: safeImagePath(body.logo_url),
      detail_title: text(body.detail_title, '', 120),
      detail_description: text(body.detail_description, '', 4000),
      script_snippet: text(body.script_snippet, '', 20000),
      tags: JSON.parse(serializeTags(body.tags)),
      active: bool(body.active, true),
      position: sec.clampInt(body.position, 0, 9999, 999),
    });
    return sendJson(res, 200, { ok: true, games: await store.games({ includeInactive: true }) });
  }

  if (pathname === '/api/admin/plans' && method === 'POST') {
    let body;
    try {
      body = await readBody(req, 256 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }
    const name = text(body.name, '', 120).trim();
    if (!name) return sendError(res, 400, 'Informe o nome do plano.');
    const id = await store.createPlan({
      name,
      duration_days: sec.clampInt(body.duration_days, 1, 36500, 30),
      price_cents: Math.max(0, Math.round(Number(body.price) * 100) || 0),
      features: JSON.parse(serializeFeatures(body.features)),
      highlight: bool(body.highlight, false),
      active: bool(body.active, true),
      position: sec.clampInt(body.position, 0, 9999, 999),
    });
    return sendJson(res, 201, { ok: true, id, plans: await store.plans({ includeInactive: true }) });
  }

  const planMatch = pathname.match(/^\/api\/admin\/plans\/(\d+)$/);
  if (planMatch && (method === 'PUT' || method === 'DELETE')) {
    const id = Number(planMatch[1]);
    if (method === 'DELETE') {
      await store.deletePlan(id);
      return sendJson(res, 200, { ok: true, plans: await store.plans({ includeInactive: true }) });
    }
    let body;
    try {
      body = await readBody(req, 256 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }
    const existing = (await store.plans({ includeInactive: true })).find((plan) => Number(plan.id) === id);
    if (!existing) return sendError(res, 404, 'Plano não encontrado.');
    await store.updatePlan(id, {
      name: text(body.name, existing.name || '', 120),
      duration_days: sec.clampInt(body.duration_days, 1, 36500, Number(existing.duration_days) || 30),
      price_cents: Math.max(0, Math.round(Number(body.price) * 100) || 0),
      features: JSON.parse(serializeFeatures(body.features)),
      highlight: bool(body.highlight, Boolean(existing.highlight)),
      active: bool(body.active, Boolean(existing.active)),
      position: sec.clampInt(body.position, 0, 9999, Number(existing.position) || 0),
    });
    return sendJson(res, 200, { ok: true, plans: await store.plans({ includeInactive: true }) });
  }

  if (pathname === '/api/admin/keys' && method === 'GET') {
    return sendJson(res, 200, { ok: true, keys: await store.keys() });
  }

  if (pathname === '/api/admin/keys' && method === 'POST') {
    let body;
    try {
      body = await readBody(req, 64 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }
    const quantity = sec.clampInt(body.quantity, 1, 25, 1);
    const planId = Number(body.plan_id) || null;
    const planDays = await store.planDuration(planId);
    const durationDays = sec.clampInt(body.duration_days, 1, 36500, planDays || 30);
    const identityMode = ['any', 'roblox', 'hwid'].includes(body.identity_mode) ? body.identity_mode : 'any';
    const identityValue = text(body.identity_value, '', 256).trim();
    const note = text(body.note, '', 500);
    const maxUses = sec.clampInt(body.max_uses, 0, 100000, 0);

    const issued = await store.createKeys({
      quantity,
      plan_id: planId,
      identity_mode: identityMode,
      identity_value: identityValue,
      duration_days: durationDays,
      max_uses: maxUses,
      note,
    });

    await store.logEvent('keys_created', `${issued.length} key(s) criada(s).`, clientIp(req));
    return sendJson(res, 201, { ok: true, issued, keys: await store.keys() });
  }

  const keyActionMatch = pathname.match(/^\/api\/admin\/keys\/(\d+)\/(renew|ban|delete)$/);
  if (keyActionMatch && method === 'POST') {
    const id = Number(keyActionMatch[1]);
    const action = keyActionMatch[2];
    const row = await store.keyExists(id);
    if (!row) return sendError(res, 404, 'Key não encontrada.');

    if (action === 'renew') {
      let body;
      try {
        body = await readBody(req, 16 * 1024);
      } catch (error) {
        return sendError(res, 400, error.message);
      }
      const days = sec.clampInt(body.days, 1, 36500, 30);
      await store.renewKey(id, days);
      await store.logEvent('key_renewed', `Key #${id} renovada por ${days} dia(s).`, clientIp(req));
      return sendJson(res, 200, { ok: true, keys: await store.keys() });
    }

    if (action === 'ban') {
      let body;
      try {
        body = await readBody(req, 16 * 1024);
      } catch (error) {
        return sendError(res, 400, error.message);
      }
      const desired = bool(body.banned, true);
      await store.setKeyBanned(id, desired);
      await store.logEvent('key_ban', `Key #${id} ${desired ? 'banida' : 'desbanida'}.`, clientIp(req));
      return sendJson(res, 200, { ok: true, keys: await store.keys() });
    }

    await store.deleteKey(id);
    await store.logEvent('key_deleted', `Key #${id} removida.`, clientIp(req));
    return sendJson(res, 200, { ok: true, keys: await store.keys() });
  }

  const scriptContentMatch = pathname.match(/^\/api\/admin\/script\/(\d+)\/content$/);
  if (scriptContentMatch && method === 'GET') {
    const id = Number(scriptContentMatch[1]);
    const row = await store.scriptContent(id);
    if (!row) return sendError(res, 404, 'Versão não encontrada.');
    return sendJson(res, 200, { ok: true, script: row });
  }

  if (pathname === '/api/admin/script' && method === 'POST') {
    let body;
    try {
      body = await readBody(req, 8 * 1024 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }
    const content = text(body.content, '', 8 * 1024 * 1024);
    if (!content.trim()) return sendError(res, 400, 'O script não pode ficar vazio.');
    const version = text(body.version, `v${Date.now()}`, 120);
    const activate = bool(body.activate, true);
    await store.saveScript({ version, content, activate });
    await store.logEvent('script_saved', `Versão ${version} salva${activate ? ' e ativada' : ''}.`, clientIp(req));
    return sendJson(res, 201, { ok: true, scripts: await store.scripts() });
  }

  const scriptActionMatch = pathname.match(/^\/api\/admin\/script\/(\d+)\/(activate|delete)$/);
  if (scriptActionMatch && method === 'POST') {
    const id = Number(scriptActionMatch[1]);
    const action = scriptActionMatch[2];
    const row = await store.scriptContent(id);
    if (!row) return sendError(res, 404, 'Versão não encontrada.');

    if (action === 'activate') {
      await store.activateScript(id);
      await store.logEvent('script_activated', `Versão #${id} ativada.`, clientIp(req));
      return sendJson(res, 200, { ok: true, scripts: await store.scripts() });
    }

    await store.deleteScript(id);
    return sendJson(res, 200, { ok: true, scripts: await store.scripts() });
  }

  if (pathname === '/api/admin/config/export' && method === 'GET') {
    return sendJson(res, 200, { ok: true, config: await store.configSnapshot() });
  }

  if (pathname === '/api/admin/config/backups' && method === 'GET') {
    return sendJson(res, 200, { ok: true, backups: await store.configBackups() });
  }

  if (pathname === '/api/admin/config/backups' && method === 'POST') {
    let body;
    try {
      body = await readBody(req, 16 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }
    const backups = await store.createConfigBackup(text(body.name, '', 120));
    await store.logEvent('config_backup', 'Snapshot de configuração criado.', clientIp(req));
    return sendJson(res, 201, { ok: true, backups });
  }

  const backupMatch = pathname.match(/^\/api\/admin\/config\/backups\/(\d+)\/(restore|delete)$/);
  if (backupMatch && method === 'POST') {
    const id = Number(backupMatch[1]);
    if (backupMatch[2] === 'delete') {
      const backups = await store.deleteConfigBackup(id);
      await store.logEvent('config_backup_deleted', `Snapshot #${id} removido.`, clientIp(req));
      return sendJson(res, 200, { ok: true, backups });
    }
    if (!(await store.restoreConfigBackup(id))) return sendError(res, 404, 'Snapshot não encontrado.');
    await store.logEvent('config_restored', `Snapshot #${id} restaurado.`, clientIp(req));
    return sendJson(res, 200, { ok: true, ...(await store.adminPayload()) });
  }

  if (pathname === '/api/admin/config/import' && method === 'POST') {
    let body;
    try {
      body = await readBody(req, 1024 * 1024);
    } catch (error) {
      return sendError(res, 400, error.message);
    }
    const raw = body.config && typeof body.config === 'object' ? body.config : body;
    try {
      await store.applyConfig(raw);
    } catch (error) {
      return sendError(res, 400, `Importação inválida: ${error.message}`);
    }
    await store.logEvent('config_imported', 'Configuração importada.', clientIp(req));
    return sendJson(res, 200, { ok: true, ...(await store.adminPayload()) });
  }

  if (pathname === '/api/admin/events' && method === 'GET') {
    return sendJson(res, 200, { ok: true, events: await store.events(100) });
  }

  return sendError(res, 404, 'Rota administrativa não encontrada.');
}

function serveScript(req, res) {
  applySecurityHeaders(req, res);
  return sendText(res, 200, LOADER_MESSAGE);
}

function serveLoader(req, res) {
  applySecurityHeaders(req, res);
  return sendText(res, 200, loaderTemplate(), MIME['.lua']);
}

function serveBootstrap(req, res) {
  applySecurityHeaders(req, res);
  const source = bootstrapSource();
  if (!source) return sendError(res, 404, 'Bootstrap indisponível.');
  res.writeHead(200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  return res.end(source);
}

async function handler(req, res) {
  try {
    const url = new URL(req.url || '/', requestOrigin(req));
    const pathname = url.pathname;

    if (!ON_VERCEL && FORCE_HTTPS && !requestIsHttps(req)) {
      const host = req.headers.host || `${HOST}:${PORT}`;
      res.writeHead(308, { Location: `https://${host}${req.url || '/'}`, 'Cache-Control': 'no-store' });
      return res.end();
    }

    applySecurityHeaders(req, res);

    if (pathname === '/script' || pathname === '/script.txt') {
      return serveScript(req, res);
    }

    if (pathname === '/loader.lua') {
      return serveLoader(req, res);
    }

    if (pathname === '/qyzhub.luau' || pathname === '/bootstrap.lua') {
      return serveBootstrap(req, res);
    }

    // Somente local: baixa a client-side modification e o hub inteiro sem key.
    if (!ON_VERCEL && (pathname === '/client-side.luau' || pathname === '/hub.luau')) {
      if (pathname === '/client-side.luau') {
        const conteudo = fs.readFileSync(path.join(store.PROJECT_ROOT, 'bootstrap', 'qyzhub.luau'));
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="client-side-modification.luau"',
          'Cache-Control': 'no-store',
        });
        return res.end(conteudo);
      }
      const hub = escolherScript(await store.activeScript(), lerScriptDoDeploy());
      if (!hub) return sendError(res, 404, 'Nenhuma versão do hub disponível.');
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="qyzhub-${hub.version}.luau"`,
        'Cache-Control': 'no-store',
      });
      return res.end(hub.content);
    }

    if (pathname.startsWith('/api/')) {
      return await handleApi(req, res, pathname);
    }

    if (ON_VERCEL) {
      // Na Vercel os arquivos de public/ são servidos pela plataforma.
      return sendError(res, 404, 'Arquivo não encontrado.');
    }

    if ((pathname === '/admin' || pathname === '/admin/') && !fs.existsSync(path.join(PUBLIC_DIR, 'admin.html'))) {
      return sendText(res, 200, 'Painel administrativo indisponível.');
    }

    return serveStatic(req, res, pathname);
  } catch (error) {
    console.error('[qyzhub] erro:', error);
    if (!res.headersSent) return sendError(res, 500, 'Erro interno do servidor.', error.message);
    return res.end();
  }
}

module.exports = {
  handler,
  serveScript,
  serveLoader,
  serveBootstrap,
  loaderTemplate,
  bootstrapSource,
  entrySnippet,
};

if (require.main === module) {
  const server = http.createServer(handler);
  setInterval(() => {
    store.cleanup().catch((error) => console.error('[qyzhub] cleanup:', error.message));
  }, 60 * 60 * 1000).unref();

  server.listen(PORT, HOST, () => {
    console.log(`QyzHub local: ${PUBLIC_BASE_URL}`);
    console.log(`Painel: ${PUBLIC_BASE_URL}/admin`);
    console.log(`Store: ${store.driver}`);
    console.log(`Senha admin padrão: ${process.env.ADMIN_PASSWORD || 'qyzhub-local'}`);
  });
}
