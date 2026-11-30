# Histórico do script do hub

Três estados reais do arquivo, em ordem. Todos passam em `luau-compile --only-parse`.

| Arquivo | Origem | Tamanho | Conteúdo |
|---|---|---|---|
| `01-original-completo.luau` | commit `21d9963` | 270.953 bytes | script original completo: aba de key fica no bootstrap, hub abre direto com Dashboard/Visuals/Movement/Combat/Performance/Others |
| `02-aba-key.luau` | commit `39d9aae` | 277.023 bytes | aba KEY dentro do hub — **descartada**, o fluxo pedido é key primeiro, depois hub |
| `03-atual.luau` | working tree | 271.033 bytes | volta exata do original `21d9963`, com dois fixes invisíveis: closure real do hook de wallbang e `VEHICLE_FLY_SPEED_CAP` antes de `applyVehicleSpeed()` |

## Client-side modification

`hub/client-side-modification.luau` (cópia em `C:\Users\qyz\Downloads\qyzhub\client-side-modification.luau`) é o arquivo que vai no executor:

1. abre o painel de key com logo, nome QyzHub, campo, botão Ativar e `Conectando ao servidor...`;
2. valida a key contra `POST /api/loader/validate` com `identity = LocalPlayer.UserId`;
3. decodifica o base64 devolvido e roda o hub com `loadstring` dentro de `pcall`;
4. guarda a key em `qyzhub.key` quando o executor tem `writefile`.

O hub não tem aba KEY. Os sliders, textos e limites voltaram exatamente como no original.

## Onde o script roda de verdade

- `hub/qyzhub-hub.luau` é a fonte versionada do hub.
- `api/hub-data.js` embute essa fonte no deploy, gerado por `scripts/build-hub-data.mjs`.
- `api/bootstrap-data.js` embute a client-side modification, gerado por `scripts/build-bootstrap-data.mjs`.
- `POST /api/loader/validate` entrega o **mais novo** entre banco e deploy.

## Regerar os embutidos depois de editar

```bash
node scripts/build-hub-data.mjs
node scripts/build-bootstrap-data.mjs
node --check api/hub-data.js
node --check api/bootstrap-data.js
```
