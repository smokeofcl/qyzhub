# Histórico do script do hub

Três estados reais do arquivo, em ordem. Todos passam em `luau-compile --only-parse`.

| Arquivo | Origem | Tamanho | Conteúdo |
|---|---|---|---|
| `01-original-completo.luau` | commit `21d9963` | 270.953 bytes | script original completo, antes de qualquer edição nossa |
| `02-aba-key.luau` | commit `39d9aae` | 277.023 bytes | aba KEY criada, navegação reorganizada, slider corrigido |
| `03-atual.luau` | working tree | 284.755 bytes | validação de key com fallback de HTTP por executor, mensagens de erro reais |

## Onde o script roda de verdade

- `hub/qyzhub-hub.luau` é a fonte versionada.
- `api/hub-data.js` embute essa mesma fonte no deploy, gerado por `scripts/build-hub-data.mjs`.
- `POST /api/loader/validate` entrega a versão **mais nova** entre o banco e o deploy:
  - upload feito pelo painel depois do deploy vence;
  - caso contrário, vale o arquivo do deploy.
- `GET /qyzhub.luau` é o bootstrap público (tela de key), não o hub inteiro.

## Regerar o embutido depois de editar o hub

```bash
node scripts/build-hub-data.mjs
node --check api/hub-data.js
```
