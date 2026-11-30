import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const origem = path.join(raiz, 'bootstrap', 'qyzhub.luau');
const destino = path.join(raiz, 'api', 'bootstrap-data.js');

const fonte = fs.readFileSync(origem, 'utf8');
if (!fonte.trim()) {
  console.error('bootstrap/qyzhub.luau esta vazio.');
  process.exit(1);
}

fs.writeFileSync(destino, `'use strict';\n\n// Bootstrap publico embutido. Gerado por scripts/build-bootstrap-data.mjs.\nmodule.exports = ${JSON.stringify(fonte)};\n`, 'utf8');
console.log(`api/bootstrap-data.js: ${fonte.length} caracteres`);
