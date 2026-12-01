'use strict';

// Camada unica de imagens. O site e o painel passam a ver as imagens do
// build mais as imagens enviadas, mesmo quando o Storage remoto esta vazio.
// Toda URL devolvida e /api/asset?path=..., identica em local e na Vercel.

const store = require('./store');
const sec = require('./security');
const path = require('node:path');

let EMBUTIDAS = {};
try {
  EMBUTIDAS = require('../api/asset-data');
} catch {
  EMBUTIDAS = {};
}

function url(folder, name) {
  return `/api/asset/${encodeURIComponent(folder)}/${encodeURIComponent(name)}`;
}

// Upload do painel: nome carrega timestamp + hash, logo a URL e conteudo puro.
// Nome legado pode ser sobrescrito, entao recebe ?v= para furar cache do navegador.
function versionada(name) {
  return /(^|[/~-])img-\d{10,}-[0-9a-f]{8,}\.[a-z0-9]+$/i.test(String(name));
}

function assetUrl(folder, name) {
  const base = url(folder, name);
  return versionada(name) ? base : `${base}?v=${encodeURIComponent(name)}`;
}

function mime(name) {
  const ext = String(path.extname(name)).toLowerCase();
  return {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
    '.avif': 'image/avif', '.ico': 'image/x-icon',
  }[ext] || 'application/octet-stream';
}

async function listAssets(folder) {
  const remotos = [];
  try {
    const itens = await store.listAssets(folder);
    if (Array.isArray(itens)) remotos.push(...itens);
  } catch {
    // Storage indisponivel: as imagens do build continuam servindo.
  }

  const vistos = new Set();
  const lista = [];
  for (const item of remotos) {
    if (!item || !item.name || vistos.has(item.name)) continue;
    vistos.add(item.name);
    lista.push({ name: item.name, url: assetUrl(folder, item.name), version: item.name });
  }
  for (const nome of Object.keys(EMBUTIDAS)) {
    const [pasta, ...resto] = nome.split('/');
    if (pasta !== folder || vistos.has(resto.join('/'))) continue;
    const arquivo = resto.join('/');
    vistos.add(arquivo);
    lista.push({ name: arquivo, url: assetUrl(folder, arquivo), version: arquivo });
  }
  lista.sort((a, b) => (a.name === b.name ? 0 : a.name < b.name ? -1 : 1));
  return lista;
}

async function downloadAsset(folder, name) {
  try {
    const remoto = await store.downloadAsset(folder, name);
    if (remoto && remoto.body && remoto.body.length) {
      return { body: remoto.body, contentType: remoto.contentType || mime(name) };
    }
  } catch {
    // cai para o build
  }
  const chave = `${folder}/${name}`.normalize('NFC');
  const encontrada = Object.keys(EMBUTIDAS).find((item) => item.normalize('NFC') === chave);
  if (encontrada) {
    return { body: Buffer.from(EMBUTIDAS[encontrada], 'base64'), contentType: mime(name) };
  }
  return null;
}

async function uploadAsset(filename, buffer, contentType, folder = 'uploads') {
  const salvo = await store.uploadAsset(filename, buffer, contentType, folder);
  // O driver sqlite devolve /assets/...; normalizo para a mesma rota da Vercel.
  return typeof salvo === 'string' && salvo.startsWith('/assets/')
    ? url(folder, filename)
    : salvo;
}

module.exports = {
  listAssets,
  downloadAsset,
  uploadAsset,
  builtinNames: () => Object.keys(EMBUTIDAS),
  hash: (buffer) => sec.sha256(buffer),
};
