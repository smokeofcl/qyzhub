// Teste de contrato do driver Supabase.
// Nao precisa de rede nem de credenciais: intercepta fetch e verifica
// se cada operacao usa a URL, o metodo e o corpo esperados pelo PostgREST.

import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

process.env.SUPABASE_URL = 'https://fake.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.KEY_PEPPER = 'pepper-de-teste';
process.env.SUPABASE_BUCKET = 'assets';
process.env.QYZHUB_STORE = 'supabase';

let failures = 0;
function check(condition, message) {
  if (!condition) {
    failures += 1;
    console.error(`FALHOU: ${message}`);
  }
}

const calls = [];

const settingsRow = {
  id: 1,
  home_eyebrow: 'HUB ROBLOX',
  home_title: 'Titulo',
  home_description: 'Descricao',
  stats_json: [{ value: '1', label: 'Jogos Ativos' }],
  about_title: 'Sobre',
  about_description: 'Sobre desc',
  pricing_title: 'Planos',
  pricing_description: 'Planos desc',
  contact_url: '#contato',
  contact_label: 'Discord',
  footer_text: 'rodape',
  updated_at: '2026-01-01T00:00:00+00:00',
};

const gameRow = {
  id: 7,
  title: 'Blox Fruits',
  description: 'desc',
  image_url: '',
  logo_url: '',
  detail_title: '',
  detail_description: '',
  script_snippet: '',
  tags_json: ['Overworld'],
  active: true,
  position: 0,
  created_at: '2026-01-01T00:00:00+00:00',
  updated_at: '2026-01-01T00:00:00+00:00',
};

function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    headers: {
      get(name) {
        const key = String(name).toLowerCase();
        for (const [headerName, value] of Object.entries(headers)) {
          if (headerName.toLowerCase() === key) return value;
        }
        return null;
      },
    },
    async text() {
      return body === null || body === undefined ? '' : JSON.stringify(body);
    },
    async arrayBuffer() {
      return new Uint8Array([1, 2, 3]).buffer;
    },
  };
}

globalThis.fetch = async (url, options = {}) => {
  const method = (options.method || 'GET').toUpperCase();
  const parsed = new URL(url);
  calls.push({ url: String(url), method, body: options.body, headers: options.headers || {} });

  if (parsed.pathname === '/rest/v1/rpc/consume_rate') {
    return jsonResponse({ allowed: true, used: 1, remaining: 9 });
  }
  if (parsed.pathname === '/rest/v1/rpc/recent_attempts') {
    return jsonResponse(3);
  }
  if (parsed.pathname === '/rest/v1/rpc/apply_config') {
    return jsonResponse(true);
  }
  if (parsed.pathname.startsWith('/storage/v1/object/list/')) {
    return jsonResponse([{ name: 'logo.png' }, { name: 'banner.png' }]);
  }
  if (parsed.pathname.startsWith('/storage/v1/object/')) {
    return jsonResponse({ Key: parsed.pathname });
  }

  if (parsed.pathname === '/rest/v1/settings') {
    if (method === 'GET') return jsonResponse([settingsRow]);
    return jsonResponse([]);
  }
  if (parsed.pathname === '/rest/v1/games') {
    if (method === 'HEAD') return jsonResponse(null, { headers: { 'content-range': '0-0/6' } });
    if (method === 'GET') return jsonResponse([gameRow]);
    if (method === 'POST') return jsonResponse([{ ...gameRow, id: 9 }]);
    return jsonResponse([]);
  }
  if (parsed.pathname === '/rest/v1/plans') {
    if (method === 'HEAD') return jsonResponse(null, { headers: { 'content-range': '0-0/3' } });
    if (method === 'GET') return jsonResponse([]);
    if (method === 'POST') return jsonResponse([{ id: 2 }]);
    return jsonResponse([]);
  }
  if (parsed.pathname === '/rest/v1/license_keys') {
    if (method === 'HEAD') return jsonResponse(null, { headers: { 'content-range': '0-0/4' } });
    if (method === 'GET') {
      const hasDigest = String(url).includes('key_digest=eq.');
      if (hasDigest) return jsonResponse([]);
      return jsonResponse([{
        id: 1, key_code: 'QYZH-AAAA', plan_id: null, identity_mode: 'any',
        identity_value: '', duration_days: 30, expires_at: '2027-01-01T00:00:00+00:00',
        max_uses: 0, uses: 0, banned: false, note: '', created_at: '2026-01-01T00:00:00+00:00',
        last_used_at: null, plans: null,
      }]);
    }
    if (method === 'POST') return jsonResponse([{ id: 11 }]);
    return jsonResponse([]);
  }
  if (parsed.pathname === '/rest/v1/script_versions') {
    if (method === 'GET') return jsonResponse([{ id: 1, version: 'v1', content: 'print(1)', active: true, created_at: '2026-01-01T00:00:00+00:00' }]);
    if (method === 'POST') return jsonResponse([{ id: 1 }]);
    return jsonResponse([]);
  }
  if (parsed.pathname === '/rest/v1/sessions') {
    if (method === 'GET') return jsonResponse([{ expires_at: '2027-01-01T00:00:00+00:00' }]);
    return jsonResponse([]);
  }
  if (parsed.pathname === '/rest/v1/events') {
    if (method === 'GET') return jsonResponse([]);
    return jsonResponse([{ id: 1 }]);
  }
  if (parsed.pathname === '/rest/v1/attempts') {
    if (method === 'HEAD') return jsonResponse(null, { headers: { 'content-range': '0-0/2' } });
    return jsonResponse([{ id: 1 }]);
  }
  return jsonResponse([]);
};

const store = require('../lib/store-supabase.js');

const settings = await store.settings();
check(settings.stats.length === 1 && settings.stats[0].label === 'Jogos Ativos', 'settings() devolve stats normalizados');
check(calls.some((c) => c.url.includes('/rest/v1/settings?select=*&id=eq.1')), 'settings() consulta por id=eq.1');

const games = await store.games();
check(games.length === 1 && Array.isArray(games[0].tags), 'games() normaliza tags');
check(calls.some((c) => c.url.includes('active=eq.true') && c.url.includes('order=position.asc,id.asc')), 'games() filtra ativos e ordena por posicao');

const allGames = await store.games({ includeInactive: true });
check(allGames.length === 1, 'games({includeInactive}) devolve linhas');

const created = await store.createGame({ title: 'Novo', tags: ['a'], active: true, position: 2 });
check(created === 9, 'createGame() devolve id numerico');
const createCall = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/rest/v1/games')).pop();
const createBody = JSON.parse(createCall.body);
check(createBody.tags_json[0] === 'a' && createBody.active === true, 'createGame() envia tags_json e active');

await store.updateGame(7, { title: 'X', tags: [], active: false, position: 0 });
const updateCall = calls.filter((c) => c.method === 'PATCH' && c.url.includes('/rest/v1/games?id=eq.7')).pop();
check(Boolean(updateCall), 'updateGame() usa PATCH com id=eq');
check(!JSON.parse(updateCall.body).created_at, 'updateGame() nao reenvia created_at');

await store.deleteGame(7);
check(calls.some((c) => c.method === 'DELETE' && c.url.includes('/rest/v1/games?id=eq.7')), 'deleteGame() usa DELETE com id=eq');

const issued = await store.createKeys({
  quantity: 2, plan_id: null, identity_mode: 'any', identity_value: '',
  duration_days: 30, max_uses: 0, note: 'n',
});
check(issued.length === 2 && issued[0].code.startsWith('QYZH-'), 'createKeys() emite codigos QYZH');
check(issued[0].id === 11, 'createKeys() devolve ids');

const rate = await store.consumeRate('login', '1.2.3.4', 10, 600);
check(rate.allowed === true && rate.remaining === 9, 'consumeRate() le o JSONB da RPC');
check(calls.some((c) => c.url.endsWith('/rpc/consume_rate')), 'consumeRate() chama a RPC');

const attempts = await store.recentAttempts('1.2.3.4', 600);
check(attempts === 3, 'recentAttempts() le a RPC');

const active = await store.activeScript();
check(active && active.content === 'print(1)', 'activeScript() devolve conteudo');

await store.saveScript({ version: 'v2', content: 'print(2)', activate: true });
check(calls.some((c) => c.method === 'PATCH' && c.url.includes('/rest/v1/script_versions?active=eq.true')), 'saveScript() desativa a anterior');

const metrics = await store.metrics();
check(metrics.games === 6 && metrics.players === 4, 'metrics() usa count=exact');

const session = await store.sessionExists('token-de-teste');
check(session === true, 'sessionExists() valida expiracao');

const uploadedUrl = await store.uploadAsset('img.png', new Uint8Array([1, 2, 3]), 'image/png', 'dashboard');
check(
  uploadedUrl === '/api/asset?path=dashboard%2Fimg.png',
  'uploadAsset() respeita a pasta e devolve URL pelo próprio host',
);

const downloaded = await store.downloadAsset('logo', 'logo.png');
check(
  downloaded.body.length === 3
  && calls.some((c) => c.method === 'GET' && c.url.includes('/storage/v1/object/assets/logo/logo.png')),
  'downloadAsset() busca o objeto com a service_role key',
);

const listed = await store.listAssets('logo');
check(
  listed.length === 2
  && listed[0].name === 'banner.png'
  && listed[1].url === '/api/asset?path=logo%2Flogo.png',
  'listAssets() ordena por nome e monta URL do proxy',
);

await store.applyConfig({ version: 1, settings, games, plans: [] });
const applyCall = calls.filter((c) => c.url.endsWith('/rpc/apply_config')).pop();
check(Boolean(applyCall) && JSON.parse(applyCall.body).p_config.version === 1, 'applyConfig() chama a RPC transacional');

check(calls.every((c) => c.headers.apikey === 'service-key' && c.headers.Authorization === 'Bearer service-key'), 'toda chamada usa a service_role key');

if (failures > 0) {
  console.error(`supabase-contract: ${failures} falha(s)`);
  process.exit(1);
}
console.log('supabase-contract: ok');
