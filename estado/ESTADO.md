# ESTADO DO PROJETO — QyzHub

Salvo em: 2026-11-30T04:43:58.223Z
Versao de deploy embutida: repo-babd9d2dad

Gerado por `node scripts/salvar.mjs`. Nao editar a mao.

| Arquivo | Bytes | SHA256 |
|---|---|---|
| bootstrap/qyzhub.luau | 16840 | `AB64900E324B6FA44607F7D9BE70B5D1EFD3590211B6CA71C7FED522B6CCF1C7` |
| hub/qyzhub-hub.luau | 271034 | `BABD9D2DAD6D049F44AC7CB4BC5BCC4FE533E2A3AA7816B1DA5604E17C6C824B` |
| hub/client-side-modification.luau | 16840 | `AB64900E324B6FA44607F7D9BE70B5D1EFD3590211B6CA71C7FED522B6CCF1C7` |
| api/bootstrap-data.js | 17685 | `2AEA3C0D63806296E6EA827CF74D9B86B2C75A966206C65E2ABD728316E6234E` |
| api/hub-data.js | 282243 | `B719AFDA644EA82BD278C6C2B0D8E31FECC764A6B4FC3DCF4CBEA4D0E577832A` |
| api/bootstrap.js | 182 | `4FAF96AB88B69040D80F0D98F6CFE326E74D4492FF1D01F146F19EA994662FBB` |
| api/loader.js | 168 | `D39CE69CC19231659A808432F676C609E0BD96979160DE70A21C203C4E83B8E5` |
| api/script.js | 165 | `5E9BFF875ED4FA78F865379CC6E4A882E32A68DC445CF00D74E9DA578A091D57` |
| server.js | 45147 | `84B0C207EEF6C713FAD3E61CC05DA64EEBEC38593B18A261509899E8B384874C` |
| vercel.json | 1242 | `46B08657F4C813C0DA88AC315959BE30AD42C89F14DAD4AD8537E79F9E1867B4` |
| package.json | 521 | `735D057089E0D8885D13B3EEB56B9DB6AABD3B7706F534217430787EB4A38BC6` |
| public/admin.html | 18099 | `B570AD5A202EABCD7CE1C5E49A71E0C426652E0FB99416C994FA350338E77635` |
| public/assets/js/admin.js | 44326 | `BC0DEB1A2E1A804C9A06DB33A386BA49146F5F864397F71A7B73BA92176F4216` |
| scripts/build-bootstrap-data.mjs | 687 | `BFE1B2D19D0C40093A28E1EDC312DA02AA27D4E57BCED23F9CB5B9C745775DA9` |
| scripts/build-hub-data.mjs | 1167 | `62E7956E07A80762CC73E7FC380DD74811CE8A314331828000C134ED802215B5` |

## Arquivos gerados a partir de fonte

- `api/bootstrap-data.js` <- `bootstrap/qyzhub.luau` (`node scripts/build-bootstrap-data.mjs`)
- `api/hub-data.js` <- `hub/qyzhub-hub.luau` (`node scripts/build-hub-data.mjs`)

## Regra de "salvar"

Quando killywilly diz **salvar**, o bench:

1. roda `node scripts/salvar.mjs` (este snapshot);
2. roda os builds embutidos se a fonte mudou;
3. `git add -A && git commit && git push origin main && git push alt main`.

O commit existente e a prova de persistencia; o snapshot e o atalho de leitura.
