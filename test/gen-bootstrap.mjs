import fs from 'node:fs';

const src = fs.readFileSync('bootstrap/qyzhub.luau', 'utf8');
const header = "'use strict';\n\n// Bootstrap publico embutido. A Vercel nao inclui arquivos fora de api/ e public/.\nmodule.exports = ";
fs.writeFileSync('api/bootstrap-data.js', header + JSON.stringify(src) + ';\n');
console.log('bootstrap-data:', fs.statSync('api/bootstrap-data.js').size, 'bytes');
