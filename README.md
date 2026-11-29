# QyzHub — vitrine, painel e API de keys

Vitrine, painel administrativo e API de keys/loader do QyzHub. Roda local em SQLite ou em produção na Vercel com Supabase (Postgres + Storage).

## Rodar local

```powershell
cd "C:\Users\qyz\Documents\Projeto Padrão\qyzhub-site"
copy .env.example .env
node server.js
```

Nesta máquina o `npm` está bloqueado pela política do PowerShell. Use `node server.js` diretamente. Se quiser usar `npm start`, habilite a execução de scripts ou rode `npm.cmd start`.

Abra:

- Site: `http://127.0.0.1:4173/`
- Painel: `http://127.0.0.1:4173/admin`
- Loader: `http://127.0.0.1:4173/loader.lua`
- Bootstrap público: `http://127.0.0.1:4173/qyzhub.luau`
- Rota pública do script: `http://127.0.0.1:4173/script` — devolve só `QyzHub disponível a todo Roblox`

Senha administrativa padrão: `qyzhub-local`. Troque em `.env` via `ADMIN_PASSWORD`.

## Deploy: GitHub + Supabase + Vercel

O repositório GitHub é a fonte; a Vercel constrói; o Supabase guarda dados e imagens. Não há passo de build: o projeto é Node puro sem dependências.

### 1. Supabase

1. Crie um projeto em `supabase.com`.
2. Abra **SQL Editor** e rode `sql/schema.sql` inteiro. Ele cria tabelas, índices, RLS fechado, seeds e as funções `consume_rate`, `recent_attempts` e `apply_config`.
3. Em **Storage**, crie um bucket chamado `assets` marcado como **Public**.
4. Em **Project Settings → API**, copie:
   - `Project URL` → `SUPABASE_URL`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY`

A `service_role` bypassa RLS. Ela só existe no servidor (Vercel Environment Variables). Nunca no navegador, nunca no GitHub.

Estrutura de objetos no bucket: as pastas `logo/`, `banner/`, `games/` e `dashboard/` alimentam as listas de imagens do painel; uploads novos vão para `uploads/`.

### 2. GitHub

```powershell
git init
git add .
git commit -m "QyzHub"
git branch -M main
git remote add origin https://github.com/smokeofcl/qyzhub.git
git push -u origin main
```

O `.gitignore` já exclui `.env`, `data/` e `node_modules/`. **Não comite `.env`.**

O arquivo que fica público no repo é `bootstrap/qyzhub.luau` — copie-o para a raiz do repo como `qyzhub.luau` se quiser que o raw do GitHub sirva direto. Ele pede a key e valida na API; nunca contém o script original.

### 3. Vercel

1. **Add New → Project → Import Git Repository** e escolha `smokeofcl/qyzhub`.
2. Framework Preset: **Other**. Build Command: vazio. Output Directory: `public`.
3. Em **Environment Variables**, adicione:

| Variável | Valor |
|---|---|
| `PUBLIC_BASE_URL` | `https://seu-projeto.vercel.app` |
| `ADMIN_PASSWORD` | senha forte do painel |
| `KEY_PEPPER` | string aleatória longa — **não troque depois de criar keys** |
| `SUPABASE_URL` | URL do projeto Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role key |
| `SUPABASE_BUCKET` | `assets` |
| `QYZHUB_STORE` | `supabase` |
| `RAW_SCRIPT_URL` | `https://raw.githubusercontent.com/smokeofcl/qyzhub/refs/heads/main/qyzhub.luau` |
| `NODE_ENV` | `production` |

4. Deploy.

`vercel.json` já mapeia `/script`, `/loader.lua`, `/qyzhub.luau` e `/api/*` para as funções em `api/`. Os arquivos de `public/` são servidos pela Vercel.

### 4. Depois do deploy

- Abra `https://seu-projeto.vercel.app/api/health` e confirme `"store":"supabase"`.
- Entre no painel e publique o script original na aba **Script**. Ele fica no Postgres, não em arquivo público.
- O snippet mostrado aos jogadores passa a ser o do `RAW_SCRIPT_URL` quando essa variável existe, senão `PUBLIC_BASE_URL/qyzhub.luau`.

## Arquitetura de dados

`lib/store.js` escolhe o driver:

- `lib/store-sqlite.js` — SQLite local via `node:sqlite`, sem instalar nada.
- `lib/store-supabase.js` — PostgREST e Storage via `fetch`, sem SDK.

As duas implementações expõem a mesma interface assíncrona, então o restante do código não sabe qual está ativa. `GET /api/health` informa o driver em uso.

## Segurança

O relatório completo, com os 21 itens e as limitações conhecidas, está em [`SECURITY.md`](SECURITY.md). Resumo do que roda nesta build:

- Sessão `HttpOnly` + `SameSite=Strict`, CSRF obrigatório em toda mutação administrativa.
- Headers `CSP`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `COOP`, `CORP` e HSTS quando HTTPS.
- Rate limit persistido por bucket e IP: login, admin, público e loader.
- SQLite local fora de `public/`; Postgres do Supabase com RLS fechado e acesso só por `service_role`. Script original apenas no banco.
- `NODE_ENV=production` desliga detalhes de erro nas respostas.
- `FORCE_HTTPS=true` redireciona HTTP para HTTPS; use atrás de um proxy TLS.

Senha em `scrypt` com parâmetros explícitos (`N=32768`). Argon2id não existe no Node nativo e o `npm` está bloqueado nesta máquina; para trocar, instale `argon2` e substitua o par `passwordDigest`/`verifyPassword`.

## O que está implementado

- Home com textos e estatísticas editáveis no painel.
- Sobre com cards de jogos cadastráveis e editáveis; clicar em um card abre detalhes com logo, título, descrição detalhada, tags e snippet do loader com botão de copiar. A categoria Jogos do painel tem a área “Detalhes do modal” para logo, título, descrição e script por jogo; campos vazios usam imagem/título/descrição do card e o loader publicado.
- Pricing com planos, duração, preço e lista de itens.
- Botão de compra levando ao link de contato configurado.
- Login administrativo com sessão em cookie `HttpOnly` e expiração de 8 horas.
- Gestão de textos, estatísticas, jogos e planos.
- Geração de keys em lote, renovação, banimento e exclusão.
- Vinculação de key a Roblox UserId ou HWID.
- Snapshots locais, restauro, exportação e importação de JSON disponíveis pela API administrativa.
- Limite de tentativas por IP na validação de key.
- Editor de versões do script com cores de sintaxe e numeração de linhas; rascunho salvo localmente no navegador, publicação cria a versão no servidor.
- Script original mantido em banco local, nunca em arquivo público.
- API de loader que entrega o script somente após key válida.
- Audit trail de login, criação de key, renovação, banimento e publicação de script.

## Paleta e movimento

Base em três tons, aplicada em fundos, superfícies e camadas do site e do painel:

- `#000000` — fundo absoluto (`--bg`, hero, página).
- `#060606` — fundo elevado (`--bg-soft`, header, rodapé, cards, inputs).
- `#0D0D0D` — superfície (`--bg-raised`, `--surface-2`, painéis e cards de plano).

Acento, texto e superfícies usam apenas branco e cinza. Nenhuma outra cor entra.

Movimento (skill `design-taste-frontend`, referência `motion.md`):

- Entrada única do hero: texto sobe 12px e a imagem do painel assenta de `scale(.995)` em 1 s.
- Flutuação contínua embutida no painel (`panelIdle`, `3.6s ease-in-out infinite`), ativa desde o primeiro frame, sem botão de pausa.
- Inclinação fixa do wrapper: `--panel-tilt-y: -7deg` e `--panel-tilt-z: 2.5deg`. Não há tilt por ponteiro.
- Nenhum estado de hover ou press mexe no painel flutuante.
- Um momento de destaque na seção de contato: o título acende uma vez quando entra em tela.
- Camada de hover e press: botão sobe 1px e afunda 1px com `scale(.985)`, card sobe 2px, imagem do jogo amplia para `1.03`, links desenham sublinhado de 1px.
- Sem revelação de cards no scroll, sem parallax e sem biblioteca de animação.
- `prefers-reduced-motion: reduce` e `data-motion="off"` param o texto, mas mantêm a flutuação do painel.

## Estrutura

```text
qyzhub-site/
  server.js
  lib/db.js
  lib/security.js
  public/
    index.html
    admin.html
    assets/css/site.css
    assets/css/admin.css
    assets/js/site.js
    assets/js/admin.js
  data/
    qyzhub.sqlite
    key-pepper.txt
  test/smoke.mjs
```

## Imagens do site

Coloque os arquivos nestas pastas:

```text
public/assets/images/logo/       logo do QyzHub
public/assets/images/banner/     imagem de fundo do hero
public/assets/images/dashboard/  print do painel flutuante na Home
public/assets/images/games/      banners dos jogos
```

Formatos aceitos: `.png`, `.jpg`, `.jpeg`, `.webp`, `.svg`.

- O site usa o primeiro arquivo de `logo/` automaticamente.
- O site usa o primeiro arquivo de `banner/` como fundo do topo.
- Em `dashboard/`, o primeiro arquivo substitui o painel ilustrado da Home. Ele herda a inclinação e o movimento de flutuação.
- A inclinação fica em `:root` no `site.css`: `--panel-tilt-y: -7deg` e `--panel-tilt-z: 2.5deg`.
- Em `games/`, o nome do arquivo pode ser igual ao título do jogo. Exemplo: `Blox Fruits` → `blox-fruits.png`.
- Sem imagem de jogo, o card aparece cinza com `SEM IMAGEM`.
- No painel, a imagem do jogo vai em um dropzone: clique abre o seletor de arquivos, arrastar também funciona. PNG, JPG, WEBP e GIF até 4 MB são enviados como binário e gravados no jogo. Botões do painel usam bordas arredondadas.

## Painel administrativo

Cinco seções, sem abas Config ou Eventos: **Geral**, **Jogos**, **Planos**, **Keys** e **Script**. Não há aviso de gravação na interface; o feedback aparece apenas por alguns segundos em `#admin-status` quando há erro.

- Geral: textos, estatísticas, contato e logo do site; cada `input` dispara gravação debounced no SQLite. Os rótulos salvos são os exibidos na home. `Jogos Ativos` e `Jogadores Registrados` são calculados ao vivo: o primeiro conta jogos ativos, o segundo conta todas as keys em `license_keys`. No painel esses dois campos aparecem como somente leitura; `Suporte 24/7h` fica `24/7`.
- Jogos: novo registro é criado ao sair do campo de título ou ao enviar o formulário; edições subsequentes gravam sozinhas.
- Planos: ordem exata dos campos — `Nome`, `Duração`, `Preço`, `Itens incluídos`, `posição`, `[destaque]`, `[ativo]`. `Duração` aceita dias, `lifetime` ou `permanente`. Só grava ao clicar em **Salvar**.
- Keys: `Nome` para busca, `Plano`, duração derivada do plano, `quantidade`, vinculação livre/ID do Roblox e `observação`, sem área de imagem. Só cria ao clicar em **Gerar keys**. Renovação, banimento e exclusão são imediatos.
- Script: editor com gutter, destaque de sintaxe Lua (paleta dark+ do VS Code), Tab de dois espaços, rascunho no `localStorage` e publicação explícita.
- Textos e números usam `Montserrat 500`, fundo preto, superfícies `#060606` e `#0D0D0D`. Um único raio de card, um par de botões e margens iguais.

## Banco

SQLite local em `data/qyzhub.sqlite`, criado automaticamente na primeira execução. Para apontar outro diretório (por exemplo uma instância isolada de teste), defina `QYZHUB_DATA_DIR`; o banco, o pepper e os WAL ficam juntos nesse diretório.

Tabelas:

- `settings` — textos, estatísticas e contato.
- `games` — cards da seção Sobre.
- `plans` — planos da seção Pricing.
- `license_keys` — keys, validade, vínculo, usos e banimento.
- `script_versions` — todas as versões do script; uma ativa.
- `sessions` — sessões administrativas.
- `attempts` — tentativas de validação por IP.
- `events` — auditoria.
- `rate_events` — contadores do limitador por bucket e IP.
- `config_backups` — snapshots de textos, jogos e planos.

O pepper das keys fica em `data/key-pepper.txt`. Não apague esse arquivo se quiser manter o hash das keys existentes.

## Configurações salvas

O painel já grava textos, jogos e planos no SQLite a cada alteração. Snapshots, restauro, exportação e importação continuam disponíveis nas rotas `/api/admin/config/*`:

- **Salvar snapshot** cria uma linha em `config_backups` com o estado atual.
- **Restaurar** reaplica um snapshot dentro de uma transação; se algo falhar, o banco volta ao estado anterior.
- **Baixar JSON** exporta o mesmo formato usado pelos snapshots.
- **Importar JSON** aceita esse formato, valida o conteúdo e reaplica tudo também em transação.

Snapshots não incluem keys, sessões, tentativas, eventos nem versões do script. Valores de `contact_url` e `image_url` são sanitizados na importação e no restauro, com as mesmas regras das rotas administrativas.

## Seed inicial

Na primeira execução, o servidor importa o script de `../QyzmuHub_fixed.lua` como `v1-importada`. Para usar outro arquivo:

```powershell
$env:INITIAL_SCRIPT_PATH="C:\caminho\do\script.lua"
node server.js
```

Para reimportar depois de já existir uma versão, use o painel em **Script → Importar .lua**.

## API

Público:

- `GET /api/site` — conteúdo da vitrine.
- `GET /api/health` — healthcheck.
- `GET /api/assets` — imagens publicadas no storage.
- `GET /api/asset?path=logo%2Farquivo.png` — imagem servida pelo próprio host.
- `GET /script` — mensagem padrão, sem código.
- `GET /loader.lua` — loader Lua.
- `GET /qyzhub.luau` — bootstrap público (pede a key, valida e executa o payload). É este arquivo que vai para o raw do GitHub.
- `POST /api/loader/validate` — valida key e devolve script em base64.

Corpo:

```json
{
  "key": "QYZH-XXXX-XXXX-XXXX",
  "identity": "123456789"
}
```

Admin, todos exigem cookie de sessão:

- `GET /api/admin/bootstrap`
- `POST /api/admin/upload` — binário com `Content-Type` da imagem, `X-Upload-Folder` e `X-Upload-Name`; responde `{ url, size }`
- `PUT /api/admin/settings`
- `POST|PUT|DELETE /api/admin/games[/:id]`
- `POST|PUT|DELETE /api/admin/plans[/:id]`
- `GET|POST /api/admin/keys`
- `POST /api/admin/keys/:id/renew`
- `POST /api/admin/keys/:id/ban`
- `POST /api/admin/keys/:id/delete`
- `POST /api/admin/script`
- `GET /api/admin/script/:id/content`
- `POST /api/admin/script/:id/activate`
- `POST /api/admin/script/:id/delete`
- `GET /api/admin/config/export`
- `GET|POST /api/admin/config/backups`
- `POST /api/admin/config/backups/:id/restore`
- `POST /api/admin/config/backups/:id/delete`
- `POST /api/admin/config/import`
- `GET /api/admin/events`
- `POST /api/admin/login`
- `POST /api/admin/logout`

## Loader no Roblox

```lua
loadstring(game:HttpGet("http://127.0.0.1:4173/loader.lua"))()("QYZH-XXXX-XXXX-XXXX", game:GetService("Players").LocalPlayer.UserId)
```

O loader nunca contém o script. Ele envia a key e a identidade para `/api/loader/validate`. A API devolve o código somente quando a key está válida, não banida, não expirada e vinculada àquela identidade.

## Entrada pelo raw do GitHub

O arquivo `bootstrap/qyzhub.luau` é o que fica **público** no repositório. Ele não carrega o script original: abre um campo de key, valida em `/api/loader/validate` e só então executa o payload. É o mesmo arquivo servido em `GET /qyzhub.luau`, com a URL da API já injetada.

```lua
loadstring(game:HttpGet("https://raw.githubusercontent.com/smokeofcl/qyzhub/refs/heads/main/qyzhub.luau"))()
```

Para o bootstrap trocar de host, defina `RAW_SCRIPT_URL` quando quiser que o snippet exibido no painel use o raw, e `PUBLIC_BASE_URL` com o domínio público real — o raw é público, mas a API precisa ser alcançável pela internet para o loader funcionar fora da sua máquina.

A regra que sustenta o modelo: **raw público = bootstrap; script original = banco, entregue só por `/api/loader/validate`.** Se o raw contiver o script original, qualquer pessoa lê sem key e o sistema de keys vira enfeite.

## Teste rápido

```powershell
node test/smoke.mjs
```

O teste sobe uma instância em porta separada, cria uma key, valida, bane e confirma a rejeição.
