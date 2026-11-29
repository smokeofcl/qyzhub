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
api/bootstrap-data.js
bootstrap/qyzhub.luau
lib/supabase.js
lib/store-sqlite.js
lib/store-supabase.js
public/admin.html
public/assets/css/admin.css
public/assets/js/admin.js
server.js
sql/schema.sql
qyzhub.luau
ATUALIZAR.md
DEPLOY.md
README.md
SECURITY.md
```

---

## O que mudou

**Painel → Geral**

- **Logo do site** ao lado do dashboard e do painel flutuante. A logo enviada
  aparece no cabeçalho do próprio painel e no site.
- Envio por clique ou arraste em `logo/`, `dashboard/` e `float/`. A imagem mais
  nova sempre vence a anterior.
- No hover das áreas de imagem, `png,jpg` fica alinhado à direita. A prévia
  aparece fora da área, sem preenchimento automático dentro do hover.
- Upload binário até 4 MB. O envio em base64 estourava o limite do Vercel e
  fazia a imagem parecer que não subia.
- As imagens são servidas por `/api/asset`, então funcionam mesmo com o bucket
  privado e não dependem de URL pública do Supabase.

**Painel → Jogos**

- Textos, estatísticas e jogos continuam gravando sozinhos, sem aviso visível.

**Painel → Planos**

- Ordem dos campos: `Nome`, `Duração`, `Preço`, `Itens incluídos`, `posição`,
  `[destaque]`, `[ativo]`.
- `Duração` aceita número de dias, `lifetime` ou `permanente`.
- Sem gravação automática: o que estiver no formulário só é enviado ao clicar
  em **Salvar**.

**Painel → Keys**

- Ordem dos campos: `Nome`, `Plano`, duração derivada do plano, `quantidade`,
  `vinculação`, `observação`.
- Sem área de imagem na key. A key é só licença, código e vínculo.
- Rótulos e placeholders revisados; a lista mostra `Livre` ou
  `ID do Roblox · <id>` em vez do valor técnico.
- Busca por nome, código ou observação.
- Sem gravação automática: a key só é criada ao clicar em **Gerar keys**.

**Painel → Script**

- Sem card solto no topo: o link raw aparece em **todos os cards do histórico**,
  inclusive no recém-publicado, com campo preenchido, snippet visível e os
  botões **Copiar link**, **Copiar snippet** e **Abrir raw**.
- Snippet copiado: `loadstring(game:HttpGet("URL"))()`.
- O link sempre aponta para `https://qyzhub.vercel.app/qyzhub.luau` — o bootstrap
  servido pelo próprio host. Links de repo privado devolviam 404.

**Bootstrap Roblox**

- Fonte maior na tela de key: título, subtítulo, campo, botão e status.
- Logo `rbxassetid://119118104035779` ao lado do título e do campo de key.
- Logo enviada em **Geral** também aparece no cabeçalho do painel.
- Snippet de entrada no próprio host:
  `loadstring(game:HttpGet("https://qyzhub.vercel.app/qyzhub.luau"))()`.

---

## Depois de atualizar

1. Abra `https://qyzhub.vercel.app/api/health` → `"store":"supabase"`.
2. Abra `/admin` e entre com a senha do `ADMIN_PASSWORD`.
3. Aba **Geral** → confira a logo do site; envie dashboard e painel flutuante
   se ainda não tiver enviado.
4. Aba **Script** → confira o link raw e o snippet.
5. Abra o site com Ctrl+F5.

---

## Publicar o script original de novo

Aba **Script** → cole o código → **Publicar versão** com **Ativar** marcado.
O código vai para o banco (`script_versions`), não para o GitHub.
O bootstrap entrega só o carregador; o script real só sai por
`/api/loader/validate` com key válida.
