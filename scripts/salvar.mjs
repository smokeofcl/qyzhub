import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destino = path.join(raiz, 'estado');
fs.mkdirSync(destino, { recursive: true });

// Arquivos que compoem o estado real do projeto. Fonte de verdade de cada parte.
const arquivos = [
  'bootstrap/qyzhub.luau',
  'hub/qyzhub-hub.luau',
  'hub/client-side-modification.luau',
  'api/bootstrap-data.js',
  'api/hub-data.js',
  'api/bootstrap.js',
  'api/loader.js',
  'api/script.js',
  'api/asset-data.js',
  'lib/assets.js',
  'lib/store-sqlite.js',
  'server.js',
  'vercel.json',
  'package.json',
  'public/admin.html',
  'public/assets/js/admin.js',
  'public/assets/js/site.js',
  'test/smoke.mjs',
  'scripts/build-bootstrap-data.mjs',
  'scripts/build-hub-data.mjs',
  'scripts/build-asset-data.mjs',
  'scripts/salvar.mjs',
];

function info(rel) {
  const abs = path.join(raiz, rel);
  if (!fs.existsSync(abs)) {
    return { arquivo: rel, existe: false };
  }
  const buf = fs.readFileSync(abs);
  const st = fs.statSync(abs);
  return {
    arquivo: rel,
    existe: true,
    bytes: buf.length,
    sha256: crypto.createHash('sha256').update(buf).digest('hex').toUpperCase(),
    mtime: new Date(st.mtimeMs).toISOString(),
  };
}

// Versao do deploy embutida no hub-data, se existir.
let deploy = null;
const hubData = path.join(raiz, 'api', 'hub-data.js');
if (fs.existsSync(hubData)) {
  const texto = fs.readFileSync(hubData, 'utf8').slice(0, 400);
  const m = texto.match(/repo-[0-9a-f]+/i);
  if (m) deploy = m[0];
}

const registros = arquivos.map(info);
const agora = new Date().toISOString();

const snapshot = {
  salvo_em: agora,
  deploy_version: deploy,
  arquivos: registros,
};
fs.writeFileSync(
  path.join(destino, 'snapshot.json'),
  JSON.stringify(snapshot, null, 2) + '\n',
  'utf8'
);

const linhas = [];
linhas.push('# ESTADO DO PROJETO — QyzHub');
linhas.push('');
linhas.push(`Salvo em: ${agora}`);
linhas.push(`Versao de deploy embutida: ${deploy ?? '(nao encontrada)'}`);
linhas.push('');
linhas.push('Gerado por `node scripts/salvar.mjs`. Nao editar a mao.');
linhas.push('');
linhas.push('| Arquivo | Bytes | SHA256 |');
linhas.push('|---|---|---|');
for (const r of registros) {
  if (r.existe) {
    linhas.push(`| ${r.arquivo} | ${r.bytes} | \`${r.sha256}\` |`);
  } else {
    linhas.push(`| ${r.arquivo} | (faltando) | - |`);
  }
}
linhas.push('');
linhas.push('## Arquivos gerados a partir de fonte');
linhas.push('');
linhas.push('- `api/bootstrap-data.js` <- `bootstrap/qyzhub.luau` (`node scripts/build-bootstrap-data.mjs`)');
linhas.push('- `api/hub-data.js` <- `hub/qyzhub-hub.luau` (`node scripts/build-hub-data.mjs`)');
linhas.push('- `api/asset-data.js` <- `public/assets/images/**` (`node scripts/build-asset-data.mjs`)');
linhas.push('');
linhas.push('## Regra de "salvar"');
linhas.push('');
linhas.push('Quando killywilly diz **salvar**, o bench:');
linhas.push('');
linhas.push('1. roda `node scripts/salvar.mjs` (este snapshot);');
linhas.push('2. roda os builds embutidos se a fonte mudou;');
linhas.push('3. `git add -A && git commit && git push origin main && git push alt main`.');
linhas.push('');
linhas.push('O commit existente e a prova de persistencia; o snapshot e o atalho de leitura.');
linhas.push('');
fs.writeFileSync(path.join(destino, 'ESTADO.md'), linhas.join('\n'), 'utf8');

console.log(`estado/ESTADO.md e estado/snapshot.json gravados`);
console.log(`deploy=${deploy ?? '-'} arquivos=${registros.filter(r => r.existe).length}/${registros.length}`);
