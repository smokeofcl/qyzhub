'use strict';

function startEntrance() {
  requestAnimationFrame(() => {
    setTimeout(() => document.documentElement.classList.add('m-enter-done'), 80);
  });
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', startEntrance, { once: true });
} else {
  startEntrance();
}

const state = {
  settings: null,
  games: [],
  plans: [],
  metrics: null,
  loaderSnippet: '',
  assets: { logo: null, banner: null, dashboard: null, float: null, games: [] },
};

// Última imagem boa vista por este navegador. Serve para pintar logo/banner no
// primeiro frame, antes do fetch — sem letra de reserva e sem piscar.
const ASSET_CACHE_KEY = 'qyzhub:assets:v1';

function readAssetCache() {
  try {
    return JSON.parse(localStorage.getItem(ASSET_CACHE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

function writeAssetCache(urls) {
  try {
    localStorage.setItem(ASSET_CACHE_KEY, JSON.stringify(urls));
  } catch { /* modo privado: segue sem cache */ }
}

function paintLogo(image, url) {
  if (!image) return;
  if (!url) {
    image.classList.remove('is-loaded');
    image.classList.add('is-missing');
    image.removeAttribute('src');
    return;
  }
  image.classList.remove('is-missing');
  image.onload = () => image.classList.add('is-loaded');
  image.onerror = () => {
    image.classList.remove('is-loaded');
    image.classList.add('is-missing');
  };
  if (image.getAttribute('src') !== url) image.src = url;
  if (image.complete && image.naturalWidth > 0) image.classList.add('is-loaded');
}

function primeAssetsFromCache() {
  const cache = readAssetCache();
  for (const id of ['#brand-logo', '#footer-logo']) paintLogo(document.querySelector(id), cache.logo || null);
  if (cache.banner) document.documentElement.style.setProperty('--hero-image', `url("${cache.banner}")`);
  if (cache.dashboard) {
    const preview = document.querySelector('#dashboard-image');
    const visual = document.querySelector('.hero-visual');
    const mock = document.querySelector('.dashboard');
    if (preview && visual && mock) {
      preview.src = cache.dashboard;
      preview.hidden = false;
      visual.classList.add('has-custom-image');
      mock.hidden = true;
    }
  }
  if (cache.float) {
    const floatImage = document.querySelector('#float-image');
    if (floatImage) {
      floatImage.src = cache.float;
      floatImage.hidden = false;
      document.querySelector('.hero-visual')?.classList.add('has-float-image');
    }
  }
}

primeAssetsFromCache();

// Painel aberto em outra aba troca a imagem: o site pega na hora, sem F5.
window.addEventListener('storage', (event) => {
  if (event.key !== ASSET_CACHE_KEY) return;
  primeAssetsFromCache();
});

function number(value) {
  return new Intl.NumberFormat('pt-BR').format(Number(value || 0));
}

const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function money(cents) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(cents || 0) / 100);
}

function contactAttributes() {
  const url = state.settings?.contact_url || '#contato';
  const external = /^https?:\/\//i.test(url);
  return { url, external };
}

function slugify(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function resolveGameImage(game) {
  const configured = String(game.image_url || '').trim();
  if (configured && !/^(linear|radial|conic)-gradient|^#|^rgb/i.test(configured)) return bustUrl(configured);

  const wanted = slugify(game.title);
  if (!wanted) return null;
  const match = (state.assets.games || []).find((asset) => {
    const file = slugify(asset.name.replace(/\.[^.]+$/, ''));
    return file === wanted || file.includes(wanted) || wanted.includes(file);
  });
  return match ? bustUrl(match.url) : null;
}

function bustUrl(value) {
  const url = String(value || '').trim();
  if (!url || /^(linear|radial|conic)-gradient|^#|^rgb/i.test(url)) return url;
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  if (/[?&]v=/.test(url)) return url;
  if (/(^|[/~-])img-\d{10,}-[0-9a-f]{8,}\.[a-z0-9]+$/i.test(url)) return url;
  return `${url}${url.includes('?') ? '&' : '?'}v=${Date.now()}`;
}

function renderAssets() {
  const logo = state.assets.logo?.url || null;
  for (const id of ['#brand-logo', '#footer-logo']) {
    paintLogo(document.querySelector(id), logo);
  }

  const banner = state.assets.banner?.url || null;
  document.documentElement.style.setProperty('--hero-image', banner ? `url("${banner}")` : 'none');

  const dashboard = state.assets.dashboard?.url || null;
  const preview = document.querySelector('#dashboard-image');
  const visual = document.querySelector('.hero-visual');
  const mock = document.querySelector('.dashboard');
  if (preview && visual && mock) {
    if (dashboard) {
      preview.src = dashboard;
      preview.hidden = false;
      visual.classList.add('has-custom-image');
      visual.setAttribute('aria-label', 'Prévia do painel QyzHub');
      mock.hidden = true;
    } else {
      preview.hidden = true;
      preview.removeAttribute('src');
      mock.hidden = false;
      visual.classList.remove('has-custom-image');
    }
  }

  const float = state.assets.float?.url || null;
  const floatImage = document.querySelector('#float-image');
  if (floatImage) {
    if (float) {
      floatImage.src = float;
      floatImage.hidden = false;
      visual?.classList.add('has-float-image');
    } else {
      floatImage.hidden = true;
      floatImage.removeAttribute('src');
      visual?.classList.remove('has-float-image');
    }
  }

  writeAssetCache({ logo, banner, dashboard, float });
}

function renderDashboard(metrics) {
  const map = {
    players: number(metrics.players),
    validations: number(metrics.validations),
    games: number(metrics.games),
  };
  for (const [key, value] of Object.entries(map)) {
    const element = document.querySelector(`[data-dash="${key}"]`);
    if (element) element.textContent = value;
  }

  const tiles = document.querySelector('#dash-tiles');
  if (tiles) {
    const list = state.games.slice(0, 4);
    tiles.innerHTML = list.length
      ? list.map((game, index) => `
          <div class="dash-tile tile-${String.fromCharCode(97 + index)}">
            <span>${escapeHtml(game.title)}</span>
            <small>Ativo</small>
          </div>
        `).join('')
      : '<div class="dash-tile tile-a"><span>Nenhum jogo</span><small>—</small></div>';
  }
}

function normalizeStatLabel(value) {
  return String(value ?? '').normalize('NFD')
    .replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
}

// Estatísticas vêm das configurações salvas. O valor de "Jogadores Registrados"
// é sempre derivado das keys, e o de "Jogos Ativos" dos jogos ativos no banco.
function statDisplayValue(stat, metrics) {
  const label = normalizeStatLabel(stat.label);
  if (label === 'jogadores registrados') return number(metrics.players);
  if (label === 'jogos ativos') return number(metrics.games);
  if (label === 'suporte 24/7h') return '24/7';
  return escapeHtml(stat.value ?? '');
}

function renderSettings() {
  const settings = state.settings;
  if (!settings) return;

  document.querySelector('#home-eyebrow').textContent = settings.home_eyebrow || 'HUB ROBLOX';
  document.querySelector('#home-title').textContent = settings.home_title || '';
  document.querySelector('#home-description').textContent = settings.home_description || '';
  document.querySelector('#about-title').textContent = settings.about_title || '';
  document.querySelector('#about-description').textContent = settings.about_description || '';
  document.querySelector('#pricing-title').textContent = settings.pricing_title || '';
  document.querySelector('#pricing-description').textContent = settings.pricing_description || '';
  document.querySelector('#footer-text').textContent = settings.footer_text || '';

  const metrics = state.metrics || {};
  const stats = document.querySelector('#stats');
  const savedStats = Array.isArray(settings.stats) ? settings.stats : [];
  const canonical = [
    { value: '', label: 'Jogos Ativos' },
    { value: '', label: 'Jogadores Registrados' },
    { value: '24/7', label: 'Suporte 24/7h' },
  ];
  const visibleStats = savedStats.length ? savedStats : canonical;
  stats.innerHTML = visibleStats.slice(0, 6).map((item) => `
    <div class="stat">
      <strong>${statDisplayValue(item, metrics)}</strong>
      <span>${escapeHtml(item.label)}</span>
    </div>
  `).join('');

  renderDashboard(metrics);

  const contact = contactAttributes();
  for (const id of ['#contact-hero', '#contact-button']) {
    const element = document.querySelector(id);
    if (!element) continue;
    element.setAttribute('href', contact.url);
    element.textContent = settings.contact_label || 'Falar no Discord';
    if (contact.external) {
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noopener noreferrer');
    }
  }
}

function gameCover(game) {
  const image = resolveGameImage(game);
  if (!image) {
    return `<div class="game-cover is-placeholder" role="img" aria-label="Sem imagem para ${escapeHtml(game.title)}"></div>`;
  }
  return `<div class="game-cover"><img src="${escapeHtml(image)}" alt="Banner de ${escapeHtml(game.title)}"><span>${escapeHtml(game.title)}</span></div>`;
}

function bindImageFallbacks() {
  $$('.game-cover img').forEach((image) => {
    image.addEventListener('error', () => {
      const cover = image.parentElement;
      cover.classList.add('is-placeholder');
      cover.setAttribute('role', 'img');
      cover.setAttribute('aria-label', 'Sem imagem disponível');
      image.remove();
      const label = cover.querySelector('span');
      if (label) label.remove();
    });
  });
}

function renderGames() {
  const grid = document.querySelector('#games-grid');
  if (!state.games.length) {
    grid.innerHTML = '<div class="empty-state">Nenhum jogo cadastrado no painel.</div>';
    return;
  }
  grid.innerHTML = state.games.map((game, index) => `
    <article class="game-card" role="button" tabindex="0" data-game-index="${index}" aria-label="Ver detalhes de ${escapeHtml(game.title)}">
      ${gameCover(game)}
      <div class="game-body">
        <h3>${escapeHtml(game.title)}</h3>
        <p>${escapeHtml(game.description)}</p>
        <div class="tags">${(game.tags || []).map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}</div>
      </div>
    </article>
  `).join('');
  bindImageFallbacks();
}

let lastFocusedCard = null;
let activeGameIndex = -1;

function showModalFallback() {
  const image = document.querySelector('#game-modal-image');
  const logo = document.querySelector('#game-modal-logo');
  const fallback = document.querySelector('#game-modal-fallback');
  if (!image || !logo || !fallback) return;
  const game = state.games[activeGameIndex] || {};
  image.removeAttribute('src');
  image.hidden = true;
  fallback.textContent = String(game.detail_title || game.title || '?').slice(0, 2).toUpperCase();
  fallback.hidden = false;
  logo.classList.add('is-placeholder');
}

function openGameModal(index) {
  const game = state.games[index];
  const modal = document.querySelector('#game-modal');
  if (!game || !modal) return;
  lastFocusedCard = document.activeElement;
  activeGameIndex = index;

  const image = document.querySelector('#game-modal-image');
  const logo = document.querySelector('#game-modal-logo');
  const fallback = document.querySelector('#game-modal-fallback');
  const source = bustUrl(String(game.logo_url || '').trim()) || resolveGameImage(game);
  if (source) {
    image.src = source;
    image.alt = `Logo de ${game.title}`;
    image.hidden = false;
    fallback.hidden = true;
    logo.classList.remove('is-placeholder');
  } else {
    showModalFallback();
  }

  document.querySelector('#game-modal-title').textContent = game.detail_title || game.title || '';
  document.querySelector('#game-modal-description').textContent = game.detail_description || game.description || '';
  document.querySelector('#game-modal-tags').innerHTML = (game.tags || [])
    .map((tag) => `<span class="tag">${escapeHtml(tag)}</span>`).join('');
  document.querySelector('#game-modal-code').value = game.script_snippet || state.loaderSnippet;
  document.querySelector('#game-modal-copy-status').textContent = '';
  document.body.classList.add('modal-open');
  modal.hidden = false;
  document.querySelector('.modal-close').focus();
}

function closeGameModal() {
  const modal = document.querySelector('#game-modal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.classList.remove('modal-open');
  if (lastFocusedCard && document.contains(lastFocusedCard)) lastFocusedCard.focus();
}

async function copyLoaderSnippet() {
  const code = document.querySelector('#game-modal-code');
  const status = document.querySelector('#game-modal-copy-status');
  const text = code.value;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      code.focus();
      code.select();
      if (!document.execCommand('copy')) throw new Error('Cópia bloqueada pelo navegador.');
      code.setSelectionRange(0, 0);
    }
    status.textContent = 'Script copiado. Cole no executor e troque SUA-KEY pela sua key.';
  } catch {
    status.textContent = 'Selecione o texto acima e copie manualmente.';
    code.focus();
    code.select();
  }
}

function setupGameModal() {
  const grid = document.querySelector('#games-grid');
  const modal = document.querySelector('#game-modal');
  if (!grid || !modal) return;
  grid.addEventListener('click', (event) => {
    const card = event.target.closest('[data-game-index]');
    if (card) openGameModal(Number(card.dataset.gameIndex));
  });
  grid.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = event.target.closest('[data-game-index]');
    if (!card) return;
    event.preventDefault();
    openGameModal(Number(card.dataset.gameIndex));
  });
  modal.querySelectorAll('[data-modal-close]').forEach((element) => {
    element.addEventListener('click', closeGameModal);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeGameModal();
  });
  document.querySelector('#game-modal-copy').addEventListener('click', copyLoaderSnippet);
  document.querySelector('#game-modal-image').addEventListener('error', showModalFallback);
}

function renderPlans() {
  const grid = document.querySelector('#plans-grid');
  if (!state.plans.length) {
    grid.innerHTML = '<div class="empty-state">Nenhum plano cadastrado no painel.</div>';
    return;
  }
  const contact = contactAttributes();
  grid.innerHTML = state.plans.map((plan) => `
    <article class="plan-card ${plan.highlight ? 'is-highlight' : ''}">
      ${plan.highlight ? '<span class="plan-badge">MAIS ESCOLHIDO</span>' : ''}
      <h3 class="plan-name">${escapeHtml(plan.name)}</h3>
      <div class="plan-price">${money(plan.price_cents)}</div>
      <span class="plan-duration">${Number(plan.duration_days)} dias de acesso</span>
      <ul class="plan-features">
        ${(plan.features || []).map((feature) => `<li>${escapeHtml(feature)}</li>`).join('')}
      </ul>
      <a class="button ${plan.highlight ? 'button-primary' : 'button-secondary'}"
         href="${escapeHtml(contact.url)}"
         ${contact.external ? 'target="_blank" rel="noopener noreferrer"' : ''}>
        Comprar key
      </a>
    </article>
  `).join('');
}

function setupNavigation() {
  const sections = ['home', 'about', 'pricing'].map((id) => document.getElementById(id)).filter(Boolean);
  const buttons = Array.from(document.querySelectorAll('[data-route]'));

  function activate(id) {
    for (const button of buttons) button.classList.toggle('is-active', button.dataset.route === id);
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const target = document.getElementById(button.dataset.route);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  for (const scrollButton of document.querySelectorAll('[data-scroll]')) {
    scrollButton.addEventListener('click', () => {
      const target = document.getElementById(scrollButton.dataset.scroll);
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  const observer = new IntersectionObserver((entries) => {
    const visible = entries
      .filter((entry) => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (visible) activate(visible.target.id);
  }, { rootMargin: '-25% 0px -55% 0px', threshold: [0.1, 0.4, 0.8] });

  for (const section of sections) observer.observe(section);
}

function setupMotion() {
  const moment = document.querySelector('[data-moment]');
  if (!moment) return;
  if (!('IntersectionObserver' in window)) {
    moment.classList.add('is-lit');
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      moment.classList.add('is-lit');
      observer.disconnect();
    }
  }, { threshold: 0.35 });
  observer.observe(moment);
}

async function load() {
  try {
    const [siteResponse, assetsResponse] = await Promise.all([
      fetch('/api/site'),
      fetch('/api/assets'),
    ]);
    const payload = await siteResponse.json();
    const assets = await assetsResponse.json();
    if (!payload.ok) throw new Error(payload.error || 'Falha ao carregar site.');
    state.settings = payload.settings;
    state.games = payload.games || [];
    state.plans = payload.plans || [];
    state.metrics = payload.metrics || null;
    state.loaderSnippet = payload.entry_snippet || payload.loader_snippet || '';
    state.assets = assets.ok ? assets : state.assets;
    renderAssets();
    renderSettings();
    renderGames();
    renderPlans();
  } catch (error) {
    console.error('QyzHub:', error);
  }
}

setupNavigation();
setupMotion();
setupGameModal();
load();
