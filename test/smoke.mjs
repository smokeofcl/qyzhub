import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const port = 4399;
const base = `http://127.0.0.1:${port}`;
const dataDir = path.join(os.tmpdir(), `qyzhub-smoke-${crypto.randomUUID()}`);

const childEnv = {
  ...process.env,
  HOST: '127.0.0.1',
  PUBLIC_BASE_URL: base,
  ADMIN_PASSWORD: 'smoke-password',
  QYZHUB_DATA_DIR: dataDir,
};

function startServer() {
  const proc = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: { ...childEnv, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stdout.on('data', () => {});
  proc.stderr.on('data', (chunk) => process.stderr.write(chunk));
  return proc;
}

let child = startServer();

async function waitForHealth() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const response = await fetch(`${base}/api/health`);
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Servidor não subiu a tempo.');
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

let cookie = '';
let csrf = '';

async function api(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const response = await fetch(`${base}${url}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(method !== 'GET' && csrf ? { 'X-CSRF-Token': csrf } : {}),
      ...(options.headers || {}),
    },
  });
  return { response, body: await response.json() };
}

try {
  await waitForHealth();

  const site = await fetch(`${base}/api/site`);
  const siteBody = await site.json();
  assert(siteBody.ok && Array.isArray(siteBody.games) && Array.isArray(siteBody.plans), 'Falha em /api/site.');
  assert(
    typeof siteBody.loader_snippet === 'string'
      && siteBody.loader_snippet.includes(`${base}/loader.lua`)
      && siteBody.loader_snippet.includes('SUA-KEY'),
    'Snippet do loader ausente em /api/site.',
  );

  const home = await fetch(`${base}/`);
  assert(home.headers.get('x-frame-options') === 'DENY', 'X-Frame-Options ausente.');
  assert(home.headers.get('x-content-type-options') === 'nosniff', 'nosniff ausente.');
  assert((home.headers.get('content-security-policy') || '').includes("script-src 'self'"), 'CSP sem script-src self.');
  const homeHtml = await home.text();
  assert(
    homeHtml.includes('id="game-modal"')
      && homeHtml.includes('id="game-modal-code"')
      && homeHtml.includes('id="game-modal-copy"'),
    'Modal de detalhes do jogo ausente na home.',
  );

  const scriptRoute = await fetch(`${base}/script`);
  const scriptText = await scriptRoute.text();
  assert(scriptText === 'QyzHub disponível a todo Roblox', 'Rota /script não devolveu a mensagem padrão.');

  const bootstrapRoute = await fetch(`${base}/qyzhub.luau`);
  const bootstrapText = await bootstrapRoute.text();
  assert(bootstrapRoute.status === 200, 'Rota /qyzhub.luau não respondeu 200.');
  assert(
    bootstrapText.includes(`${base}/api/loader/validate`) && !bootstrapText.includes('__QYZHUB_API__'),
    'Bootstrap não injetou a URL da API.',
  );
  assert(
    bootstrapText.includes('decodeBase64') && bootstrapText.includes('loadstring'),
    'Bootstrap incompleto.',
  );
  assert(
    typeof siteBody.entry_url === 'string' && siteBody.entry_snippet.includes(siteBody.entry_url),
    'entry_snippet inconsistente em /api/site.',
  );
  assert(
    !bootstrapText.includes('Qyzmu Hub') && !bootstrapText.includes('tab_dash'),
    'O script original vazou no bootstrap público.',
  );

  const invalid = await api('/api/loader/validate', {
    method: 'POST',
    body: JSON.stringify({ key: 'QYZH-AAAA-AAAA-AAAA', identity: '123' }),
  });
  assert(invalid.body.ok === false, 'Key inválida foi aceita.');

  const login = await api('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ password: 'smoke-password' }),
  });
  assert(login.body.ok === true, 'Login administrativo falhou.');
  const setCookie = login.response.headers.get('set-cookie');
  assert(Boolean(setCookie), 'Cookie de sessão não foi emitido.');
  cookie = setCookie.split(';')[0];
  csrf = login.body.csrfToken;
  assert(Boolean(csrf), 'Token CSRF não foi emitido.');

  const withoutCsrf = await fetch(`${base}/api/admin/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ quantity: 1, duration_days: 1 }),
  });
  assert(withoutCsrf.status === 403, 'Mutação sem CSRF foi aceita.');

  const created = await api('/api/admin/keys', {
    method: 'POST',
    body: JSON.stringify({
      plan_id: null,
      duration_days: 1,
      quantity: 1,
      identity_mode: 'any',
      identity_value: '',
      max_uses: 0,
      note: 'smoke test',
    }),
  });
  assert(created.body.ok && created.body.issued.length === 1, 'Falha ao criar key.');
  const keyCode = created.body.issued[0].code;
  const keyId = created.body.issued[0].id;

  const valid = await api('/api/loader/validate', {
    method: 'POST',
    body: JSON.stringify({ key: keyCode, identity: '123' }),
  });
  assert(valid.body.ok === true, 'Key válida foi rejeitada.');
  assert(valid.body.encoding === 'base64' && valid.body.script.length > 100, 'Script não foi entregue.');

  const banned = await api(`/api/admin/keys/${keyId}/ban`, {
    method: 'POST',
    body: JSON.stringify({ banned: true }),
  });
  assert(banned.body.ok === true, 'Falha ao banir key.');

  const afterBan = await api('/api/loader/validate', {
    method: 'POST',
    body: JSON.stringify({ key: keyCode, identity: '123' }),
  });
  assert(afterBan.body.ok === false && afterBan.body.reason === 'banned', 'Key banida ainda foi aceita.');

  const admin = await api('/api/admin/bootstrap');
  assert(admin.body.ok && admin.body.scripts.length >= 1, 'Bootstrap administrativo incompleto.');

  const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const upload = await api('/api/admin/upload', {
    method: 'POST',
    body: JSON.stringify({ data: `data:image/png;base64,${pngBase64}` }),
  });
  const uploadPath = new URL(upload.body.url, base).pathname.replace(/^\/api\/asset\//, '');
  assert(upload.response.status === 201 && /^uploads\/.+\.png$/.test(decodeURIComponent(uploadPath)), 'Upload de imagem válida falhou.');
  const servedUpload = await fetch(`${base}${upload.body.url}`);
  assert(servedUpload.status === 200 && servedUpload.headers.get('content-type') === 'image/png', 'Imagem enviada não foi servida.');
  const [pasta, nome] = decodeURIComponent(uploadPath || '').split('/');
  await fs.promises.unlink(path.join(root, 'public', 'assets', 'images', pasta, nome));

  const disguised = await api('/api/admin/upload', {
    method: 'POST',
    body: JSON.stringify({ data: `data:image/png;base64,${Buffer.from('<svg onload=alert(1)>').toString('base64')}` }),
  });
  assert(disguised.response.status === 400, 'Upload com conteúdo falsificado foi aceito.');

  const anonymousUpload = await fetch(`${base}/api/admin/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: `data:image/png;base64,${pngBase64}` }),
  });
  assert(anonymousUpload.status === 401, 'Upload sem sessão foi aceito.');

  const exported = await api('/api/admin/config/export');
  assert(exported.body.ok && exported.body.config.settings && Array.isArray(exported.body.config.games), 'Falha em /api/admin/config/export.');
  const originalTitle = exported.body.config.settings.home_title;

  const snapshot = await api('/api/admin/config/backups', {
    method: 'POST',
    body: JSON.stringify({ name: 'smoke config' }),
  });
  assert(snapshot.body.ok && snapshot.body.backups.length >= 1, 'Falha ao criar snapshot de configuração.');
  const backupId = snapshot.body.backups[0].id;

  const changed = await api('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ ...exported.body.config.settings, home_title: 'Temporário smoke' }),
  });
  assert(changed.body.ok && changed.body.settings.home_title === 'Temporário smoke', 'Falha ao alterar título para teste de restauro.');

  const restored = await api(`/api/admin/config/backups/${backupId}/restore`, {
    method: 'POST',
    body: '{}',
  });
  assert(restored.body.ok && restored.body.settings.home_title === originalTitle, 'Restauro de snapshot não recuperou o título.');

  const imported = await api('/api/admin/config/import', {
    method: 'POST',
    body: JSON.stringify({ config: exported.body.config }),
  });
  assert(imported.body.ok && imported.body.settings.home_title === originalTitle, 'Falha ao importar configuração exportada.');

  const invalidImport = await api('/api/admin/config/import', {
    method: 'POST',
    body: JSON.stringify({ config: { foo: 'bar' } }),
  });
  assert(invalidImport.response.status === 400, 'Configuração inválida foi importada.');

  const cleaned = await api(`/api/admin/config/backups/${backupId}/delete`, {
    method: 'POST',
    body: '{}',
  });
  assert(cleaned.body.ok && !cleaned.body.backups.some((item) => item.id === backupId), 'Falha ao excluir snapshot de teste.');

  const adminKeys = await api('/api/admin/bootstrap');
  assert(adminKeys.body.metrics.players === adminKeys.body.keys.length, 'Jogadores registrados não veio da contagem de keys.');

  const createdGame = await api('/api/admin/games', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Smoke criação modal',
      description: 'Card de teste',
      image_url: '',
      logo_url: '/assets/images/logo/Group%2015.png',
      detail_title: 'Detalhe criado',
      detail_description: 'Descrição criada junto com o jogo.',
      script_snippet: 'loadstring(game:HttpGet("http://127.0.0.1:4399/loader.lua"))()',
      tags: 'Teste',
      position: 999,
      active: true,
    }),
  });
  const createdGameRow = createdGame.body.games.find((game) => game.id === createdGame.body.id);
  assert(
    createdGameRow?.detail_title === 'Detalhe criado'
      && createdGameRow?.detail_description === 'Descrição criada junto com o jogo.'
      && Boolean(createdGameRow?.script_snippet),
    'Criação de jogo não gravou os campos do modal.',
  );
  await api(`/api/admin/games/${createdGame.body.id}`, { method: 'DELETE' });

  const gamesForDetails = await api('/api/admin/bootstrap');
  const targetGame = gamesForDetails.body.games[0];
  assert(targetGame, 'Nenhum jogo disponível para configurar o modal.');
  const detailTitle = 'Detalhe smoke';
  const detailDescription = 'Descrição exibida no modal depois de salva no painel.';
  const detailScript = 'loadstring(game:HttpGet("http://127.0.0.1:4399/loader.lua"))()';
  const detailLogo = '/assets/images/logo/Group%2015.png';
  const gameDetails = await api(`/api/admin/games/${targetGame.id}`, {
    method: 'PUT',
    body: JSON.stringify({
      ...targetGame,
      logo_url: detailLogo,
      detail_title: detailTitle,
      detail_description: detailDescription,
      script_snippet: detailScript,
    }),
  });
  const savedDetail = gameDetails.body.games.find((game) => game.id === targetGame.id);
  assert(
    savedDetail?.logo_url === detailLogo
      && savedDetail?.detail_title === detailTitle
      && savedDetail?.detail_description === detailDescription
      && savedDetail?.script_snippet === detailScript,
    'Campos do modal não foram gravados no jogo.',
  );
  const siteWithDetails = await api('/api/site');
  const publicDetail = siteWithDetails.body.games.find((game) => game.id === targetGame.id);
  assert(
    publicDetail?.logo_url === detailLogo
      && publicDetail?.detail_title === detailTitle
      && publicDetail?.detail_description === detailDescription
      && publicDetail?.script_snippet === detailScript,
    'Campos do modal não chegaram na vitrine.',
  );

  const persistedTitle = 'Persistência smoke';
  const persisted = await api('/api/admin/settings', {
    method: 'PUT',
    body: JSON.stringify({ ...exported.body.config.settings, home_title: persistedTitle }),
  });
  assert(persisted.body.settings.home_title === persistedTitle, 'Falha ao gravar título para teste de reinício.');

  child.kill('SIGTERM');
  await new Promise((resolve) => child.once('exit', resolve));
  child = startServer();
  await waitForHealth();
  const afterRestart = await api('/api/site');
  assert(afterRestart.body.settings.home_title === persistedTitle, 'Configuração foi perdida ao reiniciar o servidor.');
  assert(Array.isArray(afterRestart.body.settings.stats) && afterRestart.body.settings.stats.length === 3, 'Estatísticas salvas não sobreviveram ao reinício.');
  const afterGame = afterRestart.body.games.find((game) => game.id === targetGame.id);
  assert(
    afterGame?.detail_title === detailTitle
      && afterGame?.detail_description === detailDescription
      && afterGame?.script_snippet === detailScript
      && afterGame?.logo_url === detailLogo,
    'Configuração do modal foi perdida ao reiniciar o servidor.',
  );

  console.log('smoke: ok');
} finally {
  if (child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('exit', resolve));
  }
  try {
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  } catch { /* sistema ainda segura o WAL por instantes */ }
}
