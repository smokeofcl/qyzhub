import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const origem = path.join(raiz, 'public', 'assets', 'images');
const destino = path.join(raiz, 'api', 'asset-data.js');
const extensoes = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.ico']);

const arquivos = {};
function caminhar(dir, prefixo = '') {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      caminhar(path.join(dir, entry.name), `${prefixo}${entry.name}/`);
      continue;
    }
    if (!extensoes.has(path.extname(entry.name).toLowerCase())) continue;
    const chave = `${prefixo}${entry.name}`;
    arquivos[chave] = fs.readFileSync(path.join(dir, entry.name)).toString('base64');
  }
}
caminhar(origem);

fs.writeFileSync(
  destino,
  `'use strict';\n\n// Imagens do build, embutidas para a Vercel. Gerado por scripts/build-asset-data.mjs.\nmodule.exports = ${JSON.stringify(arquivos)};\n`,
  'utf8'
);
console.log(`api/asset-data.js: ${Object.keys(arquivos).length} imagens`);
