import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const origem = path.join(raiz, 'hub', 'qyzhub-hub.luau');
const destino = path.join(raiz, 'api', 'hub-data.js');

const fonte = fs.readFileSync(origem, 'utf8');
if (!fonte.trim()) {
  console.error('hub/qyzhub-hub.luau esta vazio.');
  process.exit(1);
}

const hash = crypto.createHash('sha256').update(fonte).digest('hex').slice(0, 10);
const versao = `repo-${hash}`;
const geradoEm = new Date().toISOString();

const saida = `'use strict';

// Script do hub embutido no deploy. Serve de fallback e de versao mais nova
// quando o banco ainda nao recebeu o upload pelo painel.
// Gerado por scripts/build-hub-data.mjs a partir de hub/qyzhub-hub.luau.

module.exports = {
  version: ${JSON.stringify(versao)},
  built_at: ${JSON.stringify(geradoEm)},
  sha256: ${JSON.stringify(hash)},
  content: ${JSON.stringify(fonte)},
};
`;

fs.writeFileSync(destino, saida, 'utf8');
console.log(`api/hub-data.js: ${versao} ${geradoEm} ${fonte.length} caracteres`);
