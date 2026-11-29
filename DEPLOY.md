# QyzHub — colocar no ar (GitHub + Vercel + Supabase)

Passo a passo, na ordem. Cada etapa diz **onde clicar** e **o que pegar**.

---

## 0. Antes de subir: uma coisa só

No arquivo `qyzhub.luau` (na raiz do projeto) existe uma linha:

```lua
    api = "__QYZHUB_API__",
```

O Vercel ainda não tem domínio, então você troca esse valor **depois do deploy** (etapa 6). Pode subir como está e ajustar no fim — é um push de 10 segundos.

---

## 1. GitHub — criar o repositório e subir os arquivos

1. Abra `https://github.com/new`.
2. **Repository name:** `qyzhub`
3. **Visibility:** Private (recomendado) ou Public.
4. **NÃO** marque "Add a README" — o projeto já tem.
5. Clique **Create repository**.

Depois, no PowerShell, na pasta do projeto:

```powershell
cd "C:\Users\qyz\Documents\Projeto Padrão\qyzhub-site"
git config user.name "smokeofcl"
git config user.email "seu-email@exemplo.com"
git add -A
git commit -m "QyzHub: site, admin, keys e loader"
git branch -M main
git remote add origin https://github.com/smokeofcl/qyzhub.git
git push -u origin main
```

Se pedir senha, use um **Personal Access Token** (GitHub → Settings → Developer settings → Tokens (classic) → Generate new token → marque `repo`). Cole o token no lugar da senha.

> O `.gitignore` já bloqueia `.env`, `data/`, `node_modules/`, `deploy/secrets.json`. Nada sensível vai subir.

---

## 2. Supabase — criar o projeto

1. Abra `https://supabase.com/dashboard` → **New project**.
2. Nome: `qyzhub`. Região: **South America (São Paulo)**. Defina a senha do banco e guarde.
3. Espere o projeto terminar de provisionar (~2 min).

---

## 3. Supabase — rodar o schema

1. No projeto, menu esquerdo → **SQL Editor** → **New query**.
2. Cole **o conteúdo inteiro** de `sql/schema.sql` (ou o bloco SQL que te mandei).
3. Clique **Run** (ou Ctrl+Enter). Deve dizer `Success`.

Isso cria as 10 tabelas, índices, RLS fechado, seeds e as 3 funções (`consume_rate`, `recent_attempts`, `apply_config`).

---

## 4. Supabase — criar o bucket de imagens

1. Menu esquerdo → **Storage** → **New bucket**.
2. Nome: `assets`
3. Pode deixar **privado**: o painel lê as imagens por `/api/asset` com a
   `service_role`. Se marcar público, também funciona.
4. **Create bucket**.

Dentro dele o painel cria/usa as pastas `logo/`, `banner/`, `games/`, `dashboard/` e `uploads/` automaticamente.

---

## 5. Supabase — pegar as duas chaves

Menu esquerdo → **Project Settings** (engrenagem) → **API**. Copie e guarde:

| Campo na tela | Vai virar |
|---|---|
| **Project URL** (`https://xxxx.supabase.co`) | `SUPABASE_URL` |
| **service_role** (em "Project API keys", clique em Reveal) | `SUPABASE_SERVICE_ROLE_KEY` |

> A `service_role` bypassa o RLS. **Nunca** coloque ela no front-end nem no GitHub. Só vai na Vercel como variável de ambiente.

---

## 6. Vercel — importar o repositório

1. Abra `https://vercel.com/new`.
2. **Import Git Repository** → escolha `smokeofcl/qyzhub` (autorize o GitHub se pedir).
3. **Framework Preset:** `Other`
4. **Build Command:** deixe vazio.
5. **Output Directory:** `public`
6. **Environment Variables** — adicione exatamente estas (nome → valor):

| Variável | Valor |
|---|---|
| `PUBLIC_BASE_URL` | `https://SEU-PROJETO.vercel.app` (veja nota abaixo) |
| `ADMIN_PASSWORD` | uma senha forte à sua escolha |
| `KEY_PEPPER` | string longa e aleatória — **não troque depois** |
| `SUPABASE_URL` | Project URL do passo 5 |
| `SUPABASE_SERVICE_ROLE_KEY` | service_role do passo 5 |
| `SUPABASE_BUCKET` | `assets` |
| `QYZHUB_STORE` | `supabase` |
| `RAW_SCRIPT_URL` | `https://raw.githubusercontent.com/smokeofcl/qyzhub/refs/heads/main/qyzhub.luau` |
| `NODE_ENV` | `production` |

> **Sobre `PUBLIC_BASE_URL`:** o domínio exato aparece depois do primeiro deploy. Se você não souber ainda, coloque `https://qyzhub.vercel.app` (o padrão do projeto chamado `qyzhub`) e confirme na tela do deploy. Se o nome final for outro, edite essa variável e faça **Redeploy**.

7. Clique **Deploy**. Espere ficar **Ready**.

---

## 7. Vercel — confirmar

Abra no navegador:

```
https://SEU-PROJETO.vercel.app/api/health
```

Deve responder algo como:

```json
{"ok":true,"service":"qyzhub","store":"supabase","time":"..."}
```

Se `"store":"supabase"` → banco conectado. Se disser `sqlite`, faltou alguma variável (revise `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `QYZHUB_STORE`).

---

## 8. Ajustar o link do script público (o push de 10s)

Agora que sabe o domínio, edite `qyzhub.luau` na raiz do projeto:

```lua
    api = "https://SEU-PROJETO.vercel.app/api/loader/validate",
```

Salve, e no PowerShell:

```powershell
cd "C:\Users\qyz\Documents\Projeto Padrão\qyzhub-site"
git add qyzhub.luau
git commit -m "aponta bootstrap para a API em producao"
git push
```

A Vercel redeploya sozinha. O snippet que os jogadores usam:

```lua
loadstring(game:HttpGet("https://qyzhub.vercel.app/qyzhub.luau"))()
```

---

## 9. Primeiro acesso ao painel

1. Abra `https://SEU-PROJETO.vercel.app/admin`
2. Entre com a senha que você definiu em `ADMIN_PASSWORD`.
3. Aba **Script** → cole o script original → **Salvar e ativar**. (Ele fica no banco, nunca em arquivo público — `/script` só devolve `QyzHub disponível a todo Roblox`.)
4. Aba **Keys** → crie uma key de teste.
5. Aba **Geral / Jogos** → edite o que quiser. Em **Planos** e **Keys**, clique em **Salvar** ou **Gerar keys**.

---

## Resumo do que precisa pegar e onde

| O quê | Onde | Vai para |
|---|---|---|
| URL do repo | github.com/new | remote do git |
| Project URL | Supabase → Settings → API | `SUPABASE_URL` |
| service_role key | Supabase → Settings → API | `SUPABASE_SERVICE_ROLE_KEY` |
| Senha do painel | você inventa | `ADMIN_PASSWORD` |
| Pepper | você inventa (longo) | `KEY_PEPPER` |
| Domínio | Vercel (após deploy) | `PUBLIC_BASE_URL` + `qyzhub.luau` |

Pronto. Site, painel, API de keys e loader no ar, com o banco e as imagens no Supabase.
