'use strict';

const state = {
  settings: null,
  games: [],
  plans: [],
  keys: [],
  scripts: [],
  events: [],
  backups: [],
  metrics: null,
  entryUrl: '',
  entrySnippet: '',
  assets: { logo: null, dashboard: null, float: null },
};

let csrfToken = '';
const timers = Object.create(null);
let statusTimer = 0;

const TAB_KEY = 'qyzhub.admin.tab';
const SCRIPT_DRAFT_KEY = 'qyzhub.admin.script-draft';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function currentTime() {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date());
}

function money(cents) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(Number(cents || 0) / 100);
}

const LIFETIME_DAYS = 36500;

function parseDuration(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (/^(lifetime|vitalicio|vitalício|eterno)$/.test(raw)) return LIFETIME_DAYS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) return 30;
  return Math.min(LIFETIME_DAYS, Math.max(1, Math.round(parsed)));
}

function formatDuration(days) {
  const value = Number(days) || 0;
  return value >= LIFETIME_DAYS ? 'lifetime' : `${value} dias`;
}

const KEY_IMAGE_MARKER = ' :: img=';

function splitKeyNote(note) {
  let raw = String(note ?? '');
  let imageUrl = '';
  const imageAt = raw.lastIndexOf(KEY_IMAGE_MARKER);
  if (imageAt >= 0) {
    imageUrl = raw.slice(imageAt + KEY_IMAGE_MARKER.length);
    raw = raw.slice(0, imageAt);
  }
  const marker = ' :: ';
  const at = raw.indexOf(marker);
  if (at < 0) return { name: '', observation: raw, imageUrl };
  return { name: raw.slice(0, at), observation: raw.slice(at + marker.length), imageUrl };
}

function joinKeyNote(name, observation, imageUrl = '') {
  let value = `${String(name || '').trim()} :: ${String(observation || '').trim()}`;
  const image = String(imageUrl || '').trim();
  if (image) value += `${KEY_IMAGE_MARKER}${image}`;
  return value;
}

function status(message, error = false) {
  const element = $('#admin-status');
  if (!element) return;
  element.textContent = message;
  element.style.color = error ? '#d4d4d4' : 'var(--success)';
  clearTimeout(statusTimer);
  if (message) {
    statusTimer = setTimeout(() => {
      if (element.textContent === message) element.textContent = '';
    }, 5000);
  }
}

async function api(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(method !== 'GET' && method !== 'HEAD' && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      ...(options.headers || {}),
    },
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Resposta inválida da API (${response.status}).`);
  }
  if (!response.ok || payload.ok === false) throw new Error(payload.error || payload.message || 'Falha na API.');
  return payload;
}

// Escrita direta: nada espera a anterior, nada avisa que salvou.
// Só erro aparece na faixa de status.
function queueSave(label, task) {
  return Promise.resolve().then(task).catch((error) => {
    status(error.message, true);
  });
}

function debounce(key, fn, delay = 250) {
  clearTimeout(timers[key]);
  timers[key] = setTimeout(fn, delay);
}

function flushTimer(key) {
  if (!timers[key]) return false;
  clearTimeout(timers[key]);
  delete timers[key];
  return true;
}

function showTab(name, persist = true) {
  const exists = $$('.side-tab').some((button) => button.dataset.tab === name);
  const tab = exists ? name : 'geral';
  $$('.side-tab').forEach((button) => button.classList.toggle('is-active', button.dataset.tab === tab));
  $$('.admin-panel').forEach((panel) => panel.classList.toggle('is-active', panel.dataset.panel === tab));
  if (persist) {
    try { localStorage.setItem(TAB_KEY, tab); } catch { /* storage indisponível */ }
  }
}

function restoreTab() {
  let tab = 'geral';
  try { tab = localStorage.getItem(TAB_KEY) || 'geral'; } catch { /* storage indisponível */ }
  showTab(tab, false);
}

function setPayload(payload) {
  state.settings = payload.settings;
  state.games = payload.games || [];
  state.plans = payload.plans || [];
  state.keys = payload.keys || [];
  state.scripts = payload.scripts || [];
  state.metrics = payload.metrics || null;
  state.entryUrl = payload.entry_url || '';
  state.entrySnippet = payload.entry_snippet || '';
  renderAll();
}

async function bootstrap() {
  setPayload(await api('/api/admin/bootstrap'));
  await loadHeroAssets();
}

async function copyText(value, label) {
  const text = String(value || '');
  if (!text) return;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const helper = document.createElement('textarea');
      helper.value = text;
      helper.setAttribute('readonly', '');
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.select();
      document.execCommand('copy');
      helper.remove();
    }
    status(`${label} copiado.`);
  } catch {
    status('Cópia bloqueada pelo navegador.', true);
  }
}

function applyBrandLogo(url) {
  const image = $('#admin-brand-logo');
  if (!image) return;
  if (url) {
    image.src = url;
    image.hidden = false;
    const mark = image.parentElement?.querySelector('.brand-mark');
    if (mark) mark.hidden = true;
  } else {
    image.removeAttribute('src');
    image.hidden = true;
    const mark = image.parentElement?.querySelector('.brand-mark');
    if (mark) mark.hidden = false;
  }
}

function renderHeroPreview(kind) {
  const config = {
    logo: { preview: '#logo-preview', box: '#logo-preview-box', drop: '#logo-drop' },
    dashboard: { preview: '#dashboard-preview', box: '#dashboard-preview-box', drop: '#dashboard-drop' },
    float: { preview: '#float-preview', box: '#float-preview-box', drop: '#float-drop' },
  }[kind];
  if (!config) return;
  const image = $(config.preview);
  const box = $(config.box);
  const zone = $(config.drop);
  if (!image || !box || !zone) return;
  const url = state.assets[kind];
  if (url) {
    image.src = url;
    box.hidden = false;
    zone.classList.add('has-image');
  } else {
    image.removeAttribute('src');
    box.hidden = true;
    zone.classList.remove('has-image');
  }
  if (kind === 'logo') applyBrandLogo(url);
}

function bindHeroUpload(kind, folder) {
  const drop = $(`#${kind}-drop`);
  const input = $(`#${kind}-file`);
  if (!drop || !input) return;
  const pick = () => input.click();
  drop.addEventListener('click', pick);
  drop.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      pick();
    }
  });
  for (const name of ['dragenter', 'dragover']) {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.add('is-dragover');
    });
  }
  for (const name of ['dragleave', 'drop']) {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.remove('is-dragover');
    });
  }
  drop.addEventListener('drop', async (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file) await uploadHeroImage(file, kind, folder);
  });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) await uploadHeroImage(file, kind, folder);
  });
}

async function uploadHeroImage(file, kind, folder) {
  const drop = $(`#${kind}-drop`);
  drop?.classList.add('is-uploading');
  try {
    const url = await uploadImageFile(file, folder);
    state.assets[kind] = url;
    renderHeroPreview(kind);
  } catch (error) {
    status(error.message, true);
  } finally {
    drop?.classList.remove('is-uploading');
  }
}

async function loadHeroAssets() {
  try {
    const assets = await api('/api/assets');
    state.assets.logo = assets.logo?.url || null;
    state.assets.dashboard = assets.dashboard?.url || null;
    state.assets.float = assets.float?.url || null;
    renderHeroPreview('logo');
    renderHeroPreview('dashboard');
    renderHeroPreview('float');
  } catch { /* assets opcionais */ }
}

function readStats() {
  return $$('.stat-row', $('#stats-editor')).map((row) => ({
    value: $('[data-stat="value"]', row).value.trim(),
    label: $('[data-stat="label"]', row).value.trim(),
  })).filter((item) => item.value || item.label);
}

function normalizeStatLabel(value) {
  return String(value ?? '').normalize('NFD')
    .replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

function renderStats() {
  const container = $('#stats-editor');
  const stats = state.settings?.stats || [];
  container.innerHTML = stats.map((stat, index) => {
    const label = normalizeStatLabel(stat.label);
    const livePlayers = label === 'jogadores registrados';
    const liveGames = label === 'jogos ativos';
    const live = livePlayers || liveGames;
    const value = livePlayers ? String(state.metrics?.players ?? 0)
      : liveGames ? String(state.metrics?.games ?? 0)
      : stat.value;
    const hint = livePlayers ? 'Número real de keys registradas'
      : liveGames ? 'Número real de jogos ativos' : '';
    return `
    <div class="stat-row" data-index="${index}">
      <input data-stat="value" value="${escapeHtml(value)}" maxlength="40" placeholder="12" aria-label="Valor da estatística ${index + 1}"${live ? ' readonly data-live="true"' : ''}${hint ? ` title="${hint}"` : ''}>
      <input data-stat="label" value="${escapeHtml(stat.label)}" maxlength="80" placeholder="jogos integrados" aria-label="Rótulo da estatística ${index + 1}">
      <button class="mini-button danger" type="button" data-remove-stat="${index}" title="Remover estatística" aria-label="Remover estatística ${index + 1}">×</button>
    </div>
  `;
  }).join('');

  $$('[data-remove-stat]', container).forEach((button) => {
    button.addEventListener('click', () => {
      const list = readStats();
      list.splice(Number(button.dataset.removeStat), 1);
      state.settings.stats = list;
      renderStats();
      scheduleSettings();
    });
  });
}

function renderSettingsForm() {
  const form = $('#settings-form');
  const settings = state.settings;
  if (!form || !settings) return;
  for (const key of [
    'home_eyebrow', 'home_title', 'home_description',
    'about_title', 'about_description', 'pricing_title', 'pricing_description',
    'contact_url', 'contact_label', 'footer_text',
  ]) {
    if (form.elements[key]) form.elements[key].value = settings[key] ?? '';
  }
  renderStats();
}

function settingsPayload() {
  const form = $('#settings-form');
  const payload = {};
  for (const key of [
    'home_eyebrow', 'home_title', 'home_description',
    'about_title', 'about_description', 'pricing_title', 'pricing_description',
    'contact_url', 'contact_label', 'footer_text',
  ]) payload[key] = form.elements[key].value;
  payload.stats = readStats();
  return payload;
}

function commitSettings() {
  flushTimer('settings');
  return queueSave('Conteúdo', async () => {
    const result = await api('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settingsPayload()),
    });
    state.settings = result.settings;
  });
}

function scheduleSettings() {
  debounce('settings', commitSettings);
}

function gamePayload(form) {
  return {
    title: form.elements.title.value,
    description: form.elements.description.value,
    image_url: form.elements.image_url.value,
    logo_url: form.elements.logo_url.value,
    detail_title: form.elements.detail_title.value,
    detail_description: form.elements.detail_description.value,
    script_snippet: form.elements.script_snippet.value,
    tags: form.elements.tags.value,
    position: Number(form.elements.position.value),
    active: form.elements.active.checked,
  };
}

function commitGame() {
  flushTimer('game');
  return queueSave('Jogos', async () => {
    const form = $('#game-form');
    const id = form.elements.id.value;
    const payload = gamePayload(form);
    if (!id && !payload.title.trim()) return;
    const result = await api(id ? `/api/admin/games/${id}` : '/api/admin/games', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    });
    if (!id) form.elements.id.value = String(result.id);
    state.games = result.games || [];
    renderGames();
    renderPlans();
  });
}

function scheduleGame() {
  const form = $('#game-form');
  if (!form.elements.id.value) return; // jogo novo é criado no blur ou no submit
  debounce('game', commitGame, 300);
}

function fillGameForm(game) {
  const form = $('#game-form');
  $('#game-form-title').textContent = game ? `Editar: ${game.title}` : 'Novo jogo';
  form.elements.id.value = game?.id || '';
  form.elements.title.value = game?.title || '';
  form.elements.description.value = game?.description || '';
  form.elements.image_url.value = game?.image_url || '';
  form.elements.logo_url.value = game?.logo_url || '';
  form.elements.detail_title.value = game?.detail_title || '';
  form.elements.detail_description.value = game?.detail_description || '';
  form.elements.script_snippet.value = game?.script_snippet || '';
  form.elements.tags.value = (game?.tags || []).join(', ');
  form.elements.position.value = game?.position ?? 999;
  form.elements.active.checked = game ? Boolean(game.active) : true;
  renderImagePreview('image');
  renderImagePreview('logo');
  flushTimer('game');
}

function planPayload(form) {
  return {
    name: form.elements.name.value,
    duration_days: parseDuration(form.elements.duration_days.value),
    price: Number(form.elements.price.value),
    features: form.elements.features.value,
    position: Number(form.elements.position.value),
    highlight: form.elements.highlight.checked,
    active: form.elements.active.checked,
  };
}

function commitPlan() {
  return queueSave('Planos', async () => {
    const form = $('#plan-form');
    const id = form.elements.id.value;
    const payload = planPayload(form);
    if (!id && !payload.name.trim()) return;
    const result = await api(id ? `/api/admin/plans/${id}` : '/api/admin/plans', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload),
    });
    if (!id) form.elements.id.value = String(result.id);
    state.plans = result.plans || [];
    renderPlans();
  });
}

function fillPlanForm(plan) {
  const form = $('#plan-form');
  $('#plan-form-title').textContent = plan ? `Editar: ${plan.name}` : 'Novo plano';
  form.elements.id.value = plan?.id || '';
  form.elements.name.value = plan?.name || '';
  form.elements.duration_days.value = formatDuration(plan?.duration_days || 30);
  form.elements.price.value = plan ? (Number(plan.price_cents) / 100).toFixed(2) : '39.90';
  form.elements.features.value = (plan?.features || []).join('\n');
  form.elements.position.value = plan?.position ?? 999;
  form.elements.highlight.checked = plan ? Boolean(plan.highlight) : false;
  form.elements.active.checked = plan ? Boolean(plan.active) : true;
}

function renderGames() {
  const list = $('#games-list');
  if (!state.games.length) {
    list.innerHTML = '<div class="list-card">Nenhum jogo cadastrado.</div>';
    return;
  }
  list.innerHTML = state.games.map((game) => `
    <article class="list-card ${game.active ? '' : 'inactive'}">
      <div class="list-top">
        <strong>#${game.id} · ${escapeHtml(game.title)}</strong>
        <span class="status-pill ${game.active ? 'ok' : 'bad'}">${game.active ? 'ativo' : 'inativo'}</span>
      </div>
      <p class="list-meta">${escapeHtml(game.description)}</p>
      <p class="list-meta">Imagem: ${escapeHtml(game.image_url || '—')}</p>
      <p class="list-meta">Logo do modal: ${escapeHtml(game.logo_url || '—')}</p>
      <p class="list-meta">Título do modal: ${escapeHtml(game.detail_title || game.title)} · Script: ${game.script_snippet ? 'personalizado' : 'padrão'}</p>
      <p class="list-meta">Tags: ${escapeHtml((game.tags || []).join(', ') || '—')} · Posição: ${game.position}</p>
      <div class="list-actions">
        <button class="mini-button" type="button" data-game-edit="${game.id}">Editar</button>
        <button class="mini-button" type="button" data-game-toggle="${game.id}">${game.active ? 'Desativar' : 'Ativar'}</button>
        <button class="mini-button danger" type="button" data-game-delete="${game.id}">Excluir</button>
      </div>
    </article>
  `).join('');
}

function renderPlans() {
  const list = $('#plans-list');
  const select = $('#key-plan-select');
  const selected = select.value;
  select.innerHTML = '<option value="">Sem plano</option>' + state.plans
    .filter((plan) => plan.active)
    .map((plan) => `<option value="${plan.id}">${escapeHtml(plan.name)} · ${formatDuration(plan.duration_days)} · ${money(plan.price_cents)}</option>`)
    .join('');
  if (selected) select.value = selected;

  if (!state.plans.length) {
    list.innerHTML = '<div class="list-card">Nenhum plano cadastrado.</div>';
    return;
  }
  list.innerHTML = state.plans.map((plan) => `
    <article class="list-card ${plan.active ? '' : 'inactive'}">
      <div class="list-top">
        <strong>#${plan.id} · ${escapeHtml(plan.name)}</strong>
        <span class="pill-row">
          <span class="status-pill ${plan.active ? 'ok' : 'bad'}">${plan.active ? 'ativo' : 'inativo'}</span>
          ${plan.highlight ? '<span class="status-pill ok">destaque</span>' : ''}
        </span>
      </div>
      <p class="list-meta">${money(plan.price_cents)} · ${formatDuration(plan.duration_days)} · posição ${plan.position}</p>
      <p class="list-meta">Itens: ${escapeHtml((plan.features || []).join(' | ') || '—')}</p>
      <div class="list-actions">
        <button class="mini-button" type="button" data-plan-edit="${plan.id}">Editar</button>
        <button class="mini-button" type="button" data-plan-toggle="${plan.id}">${plan.active ? 'Desativar' : 'Ativar'}</button>
        <button class="mini-button danger" type="button" data-plan-delete="${plan.id}">Excluir</button>
      </div>
    </article>
  `).join('');
}

function keyVisible(key) {
  const term = ($('#key-search').value || '').trim().toLowerCase();
  if (!term) return true;
  const note = splitKeyNote(key.note);
  return [note.name, note.observation, key.key_code, key.note, key.identity_value, key.plan_name]
    .some((value) => String(value || '').toLowerCase().includes(term));
}

function renderKeys() {
  const list = $('#keys-list');
  const filtered = state.keys.filter(keyVisible);
  if (!filtered.length) {
    list.innerHTML = '<div class="list-card">Nenhuma key encontrada.</div>';
    return;
  }
  list.innerHTML = filtered.map((key) => {
    const expired = new Date(key.expires_at).getTime() <= Date.now();
    const parsed = splitKeyNote(key.note);
    const image = /^(https?:\/\/|\/assets\/)/i.test(parsed.imageUrl)
      ? `<img class="key-thumb" src="${escapeHtml(parsed.imageUrl)}" alt="Imagem da key">`
      : '';
    return `
      <article class="list-card ${key.banned ? 'inactive' : ''}">
        <div class="list-top">
          <strong>${escapeHtml(key.key_code)}</strong>
          <span class="status-pill ${key.banned || expired ? 'bad' : 'ok'}">${key.banned ? 'banida' : expired ? 'expirada' : 'ativa'}</span>
        </div>
        ${image}
        <p class="list-meta">#${key.id} · ${escapeHtml(parsed.name || 'sem nome')} · ${escapeHtml(key.plan_name || 'sem plano')} · ${formatDuration(key.duration_days)}</p>
        <p class="list-meta">Validade: ${formatDate(key.expires_at)} · Usos: ${key.uses}${key.max_uses ? `/${key.max_uses}` : ''}</p>
        <p class="list-meta">Vinculação: ${escapeHtml(key.identity_mode)} ${key.identity_value ? `· ${escapeHtml(key.identity_value)}` : ''}</p>
        <p class="list-meta">Obs.: ${escapeHtml(parsed.observation || '—')} · Criada em ${formatDate(key.created_at)}</p>
        <div class="list-actions">
          <button class="mini-button" type="button" data-key-renew="${key.id}">+7 dias</button>
          <button class="mini-button" type="button" data-key-ban="${key.id}" data-banned="${key.banned ? 'false' : 'true'}">${key.banned ? 'Desbanir' : 'Banir'}</button>
          <button class="mini-button danger" type="button" data-key-delete="${key.id}">Excluir</button>
        </div>
      </article>
    `;
  }).join('');
}

function renderScripts() {
  const list = $('#scripts-list');
  if (!state.scripts.length) {
    list.innerHTML = '<div class="list-card">Nenhuma versão publicada.</div>';
    return;
  }
  // O bootstrap e servido por este host. Links de repo privado devolvem 404.
  const rawUrl = `${location.origin}/qyzhub.luau`;
  const snippet = `loadstring(game:HttpGet("${rawUrl}"))()`;
  list.innerHTML = state.scripts.map((script) => `
    <article class="list-card ${script.active ? '' : 'inactive'}" data-script-card="${script.id}">
      <div class="list-top">
        <strong>#${script.id} · ${escapeHtml(script.version)}</strong>
        <span class="status-pill ${script.active ? 'ok' : 'bad'}">${script.active ? 'ativo' : 'arquivado'}</span>
      </div>
      <p class="list-meta">${script.size.toLocaleString('pt-BR')} caracteres · ${formatDate(script.created_at)}</p>
      ${rawUrl ? `
        <div class="raw-block">
          <span class="raw-label">Link público (raw)</span>
          <div class="raw-row">
            <input class="mono-field" data-raw-url value="${escapeHtml(rawUrl)}" readonly aria-label="Link raw do script (somente a URL, sem o trecho final do snippet)">
            <button class="mini-button" type="button" data-copy-raw="url">Copiar link</button>
            <button class="mini-button" type="button" data-copy-raw="snippet">Copiar snippet</button>
            <a class="mini-button" data-raw-open href="${escapeHtml(rawUrl)}" target="_blank" rel="noopener">Abrir raw</a>
          </div>
          <label class="raw-snippet-label">Snippet pronto
            <textarea class="mono-field" data-raw-snippet rows="2" readonly spellcheck="false">${escapeHtml(snippet)}</textarea>
          </label>
          <p class="raw-hint">Para abrir no navegador, use <strong>Copiar link</strong> ou <strong>Abrir raw</strong> — copie só a URL, sem o <code>"))()</code> do snippet. Cole o snippet inteiro no executor.</p>
        </div>
      ` : ''}
      <div class="list-actions">
        <button class="mini-button" type="button" data-script-load="${script.id}">Carregar no editor</button>
        ${script.active ? '' : `<button class="mini-button" type="button" data-script-activate="${script.id}">Ativar</button>`}
        <button class="mini-button danger" type="button" data-script-delete="${script.id}">Excluir</button>
      </div>
    </article>
  `).join('');
}

function renderAll() {
  renderSettingsForm();
  renderGames();
  renderPlans();
  renderKeys();
  renderScripts();
}

function saveScriptDraft() {
  const form = $('#script-form');
  if (!form) return;
  try {
    localStorage.setItem(SCRIPT_DRAFT_KEY, JSON.stringify({
      version: form.elements.version.value,
      content: form.elements.content.value,
      activate: form.elements.activate.checked,
    }));
  } catch { /* storage indisponível */ }
}

function loadScriptDraft() {
  const form = $('#script-form');
  if (!form) return;
  try {
    const draft = JSON.parse(localStorage.getItem(SCRIPT_DRAFT_KEY) || 'null');
    if (!draft || typeof draft !== 'object') return;
    if (typeof draft.version === 'string') form.elements.version.value = draft.version;
    if (typeof draft.content === 'string') form.elements.content.value = draft.content;
    if (typeof draft.activate === 'boolean') form.elements.activate.checked = draft.activate;
  } catch { /* storage indisponível */ }
}

function scheduleScriptDraft() {
  debounce('script', saveScriptDraft, 400);
}

function publishScript() {
  flushTimer('script');
  return queueSave('Script', async () => {
    const form = $('#script-form');
    const result = await api('/api/admin/script', {
      method: 'POST',
      body: JSON.stringify({
        version: form.elements.version.value || `v${Date.now()}`,
        content: form.elements.content.value,
        activate: form.elements.activate.checked,
      }),
    });
    state.scripts = result.scripts || [];
    renderScripts();
    saveScriptDraft();
  });
}

const LUA_KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'goto', 'if', 'in',
  'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while',
]);

function highlightLua(source) {
  const text = String(source || '');
  let out = '';
  let index = 0;
  const isIdStart = (ch) => /[A-Za-z_]/.test(ch);
  const isId = (ch) => /[A-Za-z0-9_]/.test(ch);
  while (index < text.length) {
    const ch = text[index];
    const next = text[index + 1];
    if (ch === '-' && next === '-') {
      const start = index;
      index += 2;
      if (text[index] === '[' && text[index + 1] === '[') {
        index += 2;
        while (index < text.length && !(text[index] === ']' && text[index + 1] === ']')) index += 1;
        index = Math.min(text.length, index + 2);
      } else {
        while (index < text.length && text[index] !== '\n') index += 1;
      }
      out += `<span class="tok-comment">${escapeHtml(text.slice(start, index))}</span>`;
      continue;
    }
    if (ch === '[' && next === '[') {
      const start = index;
      index += 2;
      while (index < text.length && !(text[index] === ']' && text[index + 1] === ']')) index += 1;
      index = Math.min(text.length, index + 2);
      out += `<span class="tok-string">${escapeHtml(text.slice(start, index))}</span>`;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = index;
      index += 1;
      while (index < text.length) {
        if (text[index] === '\\') { index += 2; continue; }
        if (text[index] === quote) { index += 1; break; }
        index += 1;
      }
      out += `<span class="tok-string">${escapeHtml(text.slice(start, index))}</span>`;
      continue;
    }
    if (isIdStart(ch)) {
      const start = index;
      while (index < text.length && isId(text[index])) index += 1;
      const word = text.slice(start, index);
      if (LUA_KEYWORDS.has(word)) out += `<span class="tok-keyword">${word}</span>`;
      else if (text[index] === '(') out += `<span class="tok-function">${word}</span>`;
      else out += escapeHtml(word);
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const start = index;
      while (index < text.length && /[0-9a-fA-FxX._]/.test(text[index])) index += 1;
      out += `<span class="tok-number">${escapeHtml(text.slice(start, index))}</span>`;
      continue;
    }
    if ('+-*/%^#=<>~'.includes(ch)) {
      out += `<span class="tok-operator">${escapeHtml(ch)}</span>`;
      index += 1;
      continue;
    }
    if ('{}[]();:,.'.includes(ch)) {
      out += `<span class="tok-punct">${escapeHtml(ch)}</span>`;
      index += 1;
      continue;
    }
    out += escapeHtml(ch);
    index += 1;
  }
  return out;
}

function syncScriptScroll() {
  const textarea = $('#script-content');
  const highlight = $('#script-highlight');
  const gutter = $('#script-gutter');
  if (!textarea) return;
  if (highlight) highlight.scrollTop = textarea.scrollTop;
  if (highlight) highlight.scrollLeft = textarea.scrollLeft;
  if (gutter) gutter.scrollTop = textarea.scrollTop;
}

function updateScriptEditor() {
  const textarea = $('#script-content');
  if (!textarea) return;
  const code = $('#script-highlight code');
  if (code) code.innerHTML = highlightLua(textarea.value) + '\n';
  const gutter = $('#script-gutter');
  if (gutter) {
    const count = textarea.value.split('\n').length;
    gutter.textContent = Array.from({ length: count }, (_, i) => i + 1).join('\n');
  }
  syncScriptScroll();
}

function bindScriptEditor() {
  const textarea = $('#script-content');
  if (!textarea) return;
  textarea.addEventListener('scroll', syncScriptScroll, { passive: true });
  textarea.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    event.preventDefault();
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    textarea.value = textarea.value.slice(0, start) + '  ' + textarea.value.slice(end);
    textarea.selectionStart = textarea.selectionEnd = start + 2;
    updateScriptEditor();
    scheduleScriptDraft();
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler a imagem.'));
    reader.readAsDataURL(file);
  });
}

async function uploadImageFile(file, folder = 'uploads') {
  if (!file) return '';
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('Use PNG, JPG, WEBP ou GIF.');
  if (file.size > 6 * 1024 * 1024) throw new Error('A imagem passa de 6 MB.');
  const data = await fileToDataUrl(file);
  const result = await api('/api/admin/upload', {
    method: 'POST',
    body: JSON.stringify({ name: file.name, data, folder }),
  });
  return result.url;
}

const IMAGE_TARGETS = {
  image: {
    label: 'Imagem',
    zone: '#game-image-drop',
    preview: '#game-image-preview',
    file: '#game-image-file',
    clear: '#game-image-clear',
    field: 'image_url',
  },
  logo: {
    label: 'Logo',
    zone: '#game-logo-drop',
    preview: '#game-logo-preview',
    file: '#game-logo-file',
    clear: '#game-logo-clear',
    field: 'logo_url',
  },
};

function renderImagePreview(kind = 'image') {
  const target = IMAGE_TARGETS[kind];
  const form = $('#game-form');
  const zone = target && $(target.zone);
  const image = target && $(target.preview);
  if (!form || !zone || !image) return;
  const url = form.elements[target.field].value.trim();
  if (url) {
    image.src = url;
    image.hidden = false;
    zone.classList.add('has-image');
    const copy = $('.image-drop-copy', zone);
    if (copy) copy.hidden = true;
  } else {
    image.removeAttribute('src');
    image.hidden = true;
    zone.classList.remove('has-image');
    const copy = $('.image-drop-copy', zone);
    if (copy) copy.hidden = false;
  }
}

async function handleImageFile(file, kind = 'image') {
  const target = IMAGE_TARGETS[kind];
  const zone = target && $(target.zone);
  if (!file || !zone) return;
  zone.classList.add('is-uploading');
  try {
    const url = await uploadImageFile(file);
    $('#game-form').elements[target.field].value = url;
    renderImagePreview(kind);
    scheduleGame();
  } catch (error) {
    status(error.message, true);
  } finally {
    zone.classList.remove('is-uploading');
  }
}

function bindImageDrop() {
  const form = $('#game-form');
  if (!form) return;
  for (const [kind, target] of Object.entries(IMAGE_TARGETS)) {
    const zone = $(target.zone);
    const input = $(target.file);
    const clear = $(target.clear);
    if (!zone || !input) continue;
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        input.click();
      }
    });
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.value = '';
      if (file) await handleImageFile(file, kind);
    });
    for (const name of ['dragenter', 'dragover']) {
      zone.addEventListener(name, (event) => {
        event.preventDefault();
        zone.classList.add('is-dragover');
      });
    }
    for (const name of ['dragleave', 'drop']) {
      zone.addEventListener(name, (event) => {
        event.preventDefault();
        zone.classList.remove('is-dragover');
      });
    }
    zone.addEventListener('drop', async (event) => {
      const file = event.dataTransfer?.files?.[0];
      if (file) await handleImageFile(file, kind);
    });
    if (clear) {
      clear.addEventListener('click', () => {
        form.elements[target.field].value = '';
        renderImagePreview(kind);
        scheduleGame();
      });
    }
    form.elements[target.field].addEventListener('input', () => renderImagePreview(kind));
  }
}

function renderKeyImagePreview() {
  const form = $('#key-form');
  const zone = $('#key-image-drop');
  const box = $('#key-image-preview-box');
  const image = $('#key-image-preview');
  if (!form || !zone || !box || !image) return;
  const url = form.elements.image_url.value.trim();
  if (url) {
    image.src = url;
    box.hidden = false;
    zone.classList.add('has-image');
  } else {
    image.removeAttribute('src');
    box.hidden = true;
    zone.classList.remove('has-image');
  }
}

async function handleKeyImageFile(file) {
  const zone = $('#key-image-drop');
  if (!file || !zone) return;
  zone.classList.add('is-uploading');
  try {
    const url = await uploadImageFile(file, 'keys');
    $('#key-form').elements.image_url.value = url;
    renderKeyImagePreview();
  } catch (error) {
    status(error.message, true);
  } finally {
    zone.classList.remove('is-uploading');
  }
}

function bindKeyImageDrop() {
  const form = $('#key-form');
  const zone = $('#key-image-drop');
  const input = $('#key-image-file');
  const clear = $('#key-image-clear');
  if (!form || !zone || !input) return;
  const pick = () => input.click();
  zone.addEventListener('click', pick);
  zone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      pick();
    }
  });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) await handleKeyImageFile(file);
  });
  for (const name of ['dragenter', 'dragover']) {
    zone.addEventListener(name, (event) => {
      event.preventDefault();
      zone.classList.add('is-dragover');
    });
  }
  for (const name of ['dragleave', 'drop']) {
    zone.addEventListener(name, (event) => {
      event.preventDefault();
      zone.classList.remove('is-dragover');
    });
  }
  zone.addEventListener('drop', async (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (file) await handleKeyImageFile(file);
  });
  clear?.addEventListener('click', () => {
    form.elements.image_url.value = '';
    renderKeyImagePreview();
  });
}

function bindEvents() {
  $$('.side-tab').forEach((button) => {
    button.addEventListener('click', () => showTab(button.dataset.tab));
  });

  $('#add-stat').addEventListener('click', () => {
    if (!state.settings) return;
    state.settings.stats = [...readStats(), { value: '', label: '' }];
    renderStats();
    scheduleSettings();
  });

  bindScriptEditor();
  bindImageDrop();
  bindKeyImageDrop();
  bindHeroUpload('logo', 'logo');
  bindHeroUpload('dashboard', 'dashboard');
  bindHeroUpload('float', 'float');

  $('#settings-form').addEventListener('input', scheduleSettings);
  $('#settings-form').addEventListener('change', scheduleSettings);
  $('#stats-editor').addEventListener('input', scheduleSettings);
  $('#settings-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await commitSettings();
  });

  $('#game-form').addEventListener('input', scheduleGame);
  $('#game-form').addEventListener('change', () => {
    const form = $('#game-form');
    // Cria o jogo quando o usuário sai do campo de título com algum texto.
    if (!form.elements.id.value && form.elements.title.value.trim()) commitGame();
    else scheduleGame();
  });
  $('#game-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await commitGame();
    fillGameForm(null);
  });
  $('#game-cancel').addEventListener('click', () => {
    fillGameForm(null);
  });

  $('#games-list').addEventListener('click', async (event) => {
    const edit = event.target.closest('[data-game-edit]');
    const toggle = event.target.closest('[data-game-toggle]');
    const remove = event.target.closest('[data-game-delete]');
    if (edit) {
      fillGameForm(state.games.find((game) => game.id === Number(edit.dataset.gameEdit)));
      return;
    }
    const id = toggle?.dataset.gameToggle || remove?.dataset.gameDelete;
    if (!id) return;
    await queueSave('Jogos', async () => {
      if (toggle) {
        const game = state.games.find((item) => item.id === Number(id));
        const result = await api(`/api/admin/games/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...game, active: !game.active }),
        });
        state.games = result.games || [];
      } else {
        const result = await api(`/api/admin/games/${id}`, { method: 'DELETE' });
        state.games = result.games || [];
      }
      renderGames();
      renderPlans();
    });
  });

  $('#plan-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await commitPlan();
    fillPlanForm(null);
  });
  $('#plan-cancel').addEventListener('click', () => {
    fillPlanForm(null);
  });

  $('#plans-list').addEventListener('click', async (event) => {
    const edit = event.target.closest('[data-plan-edit]');
    const toggle = event.target.closest('[data-plan-toggle]');
    const remove = event.target.closest('[data-plan-delete]');
    if (edit) {
      fillPlanForm(state.plans.find((plan) => plan.id === Number(edit.dataset.planEdit)));
      return;
    }
    const id = toggle?.dataset.planToggle || remove?.dataset.planDelete;
    if (!id) return;
    await queueSave('Planos', async () => {
      if (toggle) {
        const plan = state.plans.find((item) => item.id === Number(id));
        const result = await api(`/api/admin/plans/${id}`, {
          method: 'PUT',
          body: JSON.stringify({ ...plan, active: !plan.active }),
        });
        state.plans = result.plans || [];
      } else {
        const result = await api(`/api/admin/plans/${id}`, { method: 'DELETE' });
        state.plans = result.plans || [];
      }
      renderPlans();
    });
  });

  $('#key-plan-select').addEventListener('change', () => {
    const plan = state.plans.find((item) => item.id === Number($('#key-plan-select').value));
    $('#key-form').elements.duration_days.value = formatDuration(plan?.duration_days || 30);
  });

  $('#key-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const payload = {
      plan_id: form.elements.plan_id.value || null,
      duration_days: parseDuration(form.elements.duration_days.value),
      quantity: Number(form.elements.quantity.value),
      identity_mode: form.elements.identity_mode.value,
      identity_value: form.elements.identity_value.value,
      note: joinKeyNote(form.elements.name.value, form.elements.note.value, form.elements.image_url.value),
    };
    await queueSave('Keys', async () => {
      const result = await api('/api/admin/keys', { method: 'POST', body: JSON.stringify(payload) });
      const output = $('#issued-keys');
      output.hidden = false;
      output.textContent = result.issued.map((item) => `${item.code}  (id ${item.id})`).join('\n');
      state.keys = result.keys || [];
      renderKeys();
      status(`${result.issued.length} key(s) gerada(s).`);
    });
  });

  const toggleIdentityValue = () => {
    const field = $('#key-identity-value-field');
    if (field) field.hidden = $('#key-identity-mode').value !== 'roblox';
  };
  $('#key-identity-mode').addEventListener('change', toggleIdentityValue);
  toggleIdentityValue();

  $('#key-search').addEventListener('input', renderKeys);

  $('#keys-list').addEventListener('click', async (event) => {
    const renew = event.target.closest('[data-key-renew]');
    const ban = event.target.closest('[data-key-ban]');
    const remove = event.target.closest('[data-key-delete]');
    let url;
    let body;
    if (renew) {
      url = `/api/admin/keys/${renew.dataset.keyRenew}/renew`;
      body = { days: 7 };
    } else if (ban) {
      url = `/api/admin/keys/${ban.dataset.keyBan}/ban`;
      body = { banned: ban.dataset.banned === 'true' };
    } else if (remove) {
      url = `/api/admin/keys/${remove.dataset.keyDelete}/delete`;
      body = {};
    } else return;
    await queueSave('Keys', async () => {
      const result = await api(url, { method: 'POST', body: JSON.stringify(body) });
      state.keys = result.keys || [];
      renderKeys();
    });
  });

  $('#script-form').addEventListener('input', () => {
    updateScriptEditor();
    scheduleScriptDraft();
  });
  $('#script-form').addEventListener('change', scheduleScriptDraft);
  $('#script-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await publishScript();
  });

  $('#script-file').addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const content = await file.text();
    $('#script-form').elements.content.value = content;
    $('#script-form').elements.version.value = file.name.replace(/\.(lua|txt)$/i, '') + '-' + new Date().toISOString().slice(0, 10);
    updateScriptEditor();
    saveScriptDraft();
  });

  // Clique no campo seleciona so a URL, sem o "))()" do snippet.
  $('#scripts-list').addEventListener('focusin', (event) => {
    const field = event.target.closest('[data-raw-url], [data-raw-snippet]');
    if (field) field.select();
  });

  $('#scripts-list').addEventListener('click', async (event) => {
    const field = event.target.closest('[data-raw-url], [data-raw-snippet]');
    if (field) field.select();
    const copy = event.target.closest('[data-copy-raw]');
    if (copy) {
      const card = copy.closest('[data-script-card]');
      const url = card?.querySelector('[data-raw-url]')?.value || '';
      const snippet = card?.querySelector('[data-raw-snippet]')?.value || `loadstring(game:HttpGet("${url}"))()`;
      copyText(copy.dataset.copyRaw === 'snippet' ? snippet : url, copy.dataset.copyRaw === 'snippet' ? 'Snippet' : 'Link');
      return;
    }
    const load = event.target.closest('[data-script-load]');
    const activate = event.target.closest('[data-script-activate]');
    const remove = event.target.closest('[data-script-delete]');
    if (load) {
      try {
        const result = await api(`/api/admin/script/${load.dataset.scriptLoad}/content`);
        $('#script-form').elements.content.value = result.script.content;
        $('#script-form').elements.version.value = result.script.version + '-copia';
        $('#script-form').elements.activate.checked = false;
        updateScriptEditor();
        saveScriptDraft();
      } catch (error) {
        status(error.message, true);
      }
      return;
    }
    const id = activate?.dataset.scriptActivate || remove?.dataset.scriptDelete;
    if (!id) return;
    await queueSave('Script', async () => {
      const result = await api(`/api/admin/script/${id}/${activate ? 'activate' : 'delete'}`, {
        method: 'POST',
        body: '{}',
      });
      state.scripts = result.scripts || [];
      renderScripts();
    });
  });

  $('#logout-button').addEventListener('click', async () => {
    await api('/api/admin/logout', { method: 'POST', body: '{}' }).catch(() => {});
    location.reload();
  });
}

async function loadAdminAssets() {
  try {
    const assets = await api('/api/assets');
    const logo = assets.logo?.url || null;
    const image = $('#admin-brand-logo');
    if (image && logo) {
      image.src = logo;
      image.hidden = false;
      const mark = image.parentElement.querySelector('.brand-mark');
      if (mark) mark.hidden = true;
    }
    const datalist = $('#game-images');
    if (datalist) {
      datalist.innerHTML = (assets.games || [])
        .map((asset) => `<option value="${escapeHtml(asset.url)}"></option>`)
        .join('');
    }
  } catch { /* assets opcionais */ }
}

async function init() {
  bindEvents();
  await loadAdminAssets();
  try {
    const check = await api('/api/admin/check');
    csrfToken = check.csrfToken || '';
    if (!check.authenticated) {
      $('#login-view').hidden = false;
      $('#login-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const message = $('#login-message');
        message.textContent = '';
        try {
          const login = await api('/api/admin/login', {
            method: 'POST',
            body: JSON.stringify({ password: $('#login-password').value }),
          });
          csrfToken = login.csrfToken || '';
          $('#login-view').hidden = true;
          $('#admin-main').hidden = false;
          await bootstrap();
          loadScriptDraft();
          updateScriptEditor();
          restoreTab();
        } catch (error) {
          message.textContent = error.message;
        }
      });
      return;
    }
    $('#admin-main').hidden = false;
    await bootstrap();
    loadScriptDraft();
    updateScriptEditor();
    restoreTab();
  } catch (error) {
    $('#login-view').hidden = false;
    $('#login-message').textContent = error.message;
  }
}

init();
