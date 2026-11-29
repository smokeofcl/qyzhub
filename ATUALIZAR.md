# Como atualizar o QyzHub

A Vercel redeploya sozinha a cada push no repositório. Você não precisa rodar
build, instalar nada nem clicar em Deploy.

---

## Atualização pelo GitHub (jeito mais rápido)

1. Abra `https://github.com/smokeofcl/qyzhubb` (ou `qyzhub`, o que a Vercel usa).
2. Clique em **Add file** → **Upload files**.
3. Arraste **mantendo as pastas** os arquivos alterados.
4. **Commit changes**.
5. Vercel → **Deployments**: um build novo começa em segundos. Espere **Ready**.
6. Abra o site e o `/admin` com **Ctrl+F5** (cache do navegador).

> O GitHub web aceita arrastar arquivos, mas **não** preserva pastas vazias e não
> apaga arquivo que saiu do projeto. Para remoções, use o terminal.

## Atualização pelo terminal (recomendado)

```powershell
cd "C:\Users\qyz\Documents\Projeto Padrão\qyzhub-site"
git add -A
git commit -m "atualiza painel"
git push
```

Se o remoto estiver apontando para o repo errado:

```powershell
git remote -v
git remote set-url origin https://github.com/smokeofcl/qyzhubb.git
git push --force -u origin main
```

---

## Arquivos desta atualização

Só estes mudaram. Se for subir manualmente, são eles:

```
server.js
lib/store-sqlite.js
lib/store-supabase.js
public/admin.html
public/index.html
public/assets/css/admin.css
public/assets/css/site.css
public/assets/js/admin.js
public/assets/js/site.js
test/supabase-contract.mjs
ATUALIZAR.md
```

---

## O que mudou

**Painel → Geral**

- Nova seção **Imagens do topo**, com dois campos de clique/arraste:
  - **Imagem do dashboard** — substitui o painel desenhado no hero.
  - **Painel flutuante** — card pequeno e inclinado sobreposto ao dashboard.
- Upload direto na pasta certa do Supabase Storage (`dashboard/` e `float/`).
  A imagem mais nova sempre vence a anterior.
- Removidas as mensagens de autosave. Só erro aparece na faixa de status.
- Ações de excluir, ativar/desativar e renovar key agora rodam na hora, sem fila.

**Painel → Script**

- Sem card solto no topo: o link raw aparece em **todos os cards do histórico**,
  inclusive no recém-publicado, com campo preenchido, snippet visível e os
  botões **Copiar link**, **Copiar snippet** e **Abrir raw**.
- Snippet copiado: `loadstring(game:HttpGet("URL"))()`.
- O link sempre aponta para `https://qyzhub.vercel.app/qyzhub.luau` — o bootstrap
  servido pelo próprio host. Links de repo privado devolviam 404.

**Site**

- O painel flutuante é renderizado sobre o dashboard quando existe imagem em
  `float/`.

---

## Depois de atualizar

1. Abra `https://qyzhub.vercel.app/api/health` → `"store":"supabase"`.
2. Abra `/admin` e entre com a senha do `ADMIN_PASSWORD`.
3. Aba **Geral** → envie a imagem do dashboard e a do painel flutuante.
4. Aba **Script** → confira o link raw e o snippet.
5. Abra o site com Ctrl+F5.

---

## Publicar o script original de novo

Aba **Script** → cole o código → **Publicar versão** com **Ativar** marcado.
O código vai para o banco (`script_versions`), não para o GitHub.
O raw do GitHub entrega só o bootstrap; o script real só sai por
`/api/loader/validate` com key válida.
