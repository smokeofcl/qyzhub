# QyzHub — Relatório de segurança

Revisão de 28/11/2026 sobre a build local em `qyzhub-site`. Cada item abaixo foi implementado e verificado por `node --check`, `node test/smoke.mjs` e checagem de runtime em `http://127.0.0.1:4173`.

## Resumo

- Superfície pública: vitrine, `/api/site`, `/api/assets`, `/loader.lua`, `/script`, `/api/loader/validate`.
- Superfície administrativa: `/admin` e `/api/admin/*`, protegidas por sessão `HttpOnly` + CSRF.
- Dependências externas: nenhuma. Isso remove a maior parte do risco de supply chain e de pacote desatualizado.
- Banco: SQLite local em `data/` (fora da pasta pública) ou Postgres no Supabase em produção.
- Script original: apenas no banco; nunca em arquivo público e nunca em rota pública.

## Itens pedidos

1. **Autenticação adequada — implementado.**
   Senha administrativa em hash `scrypt` (`lib/security.js`), parâmetros explícitos `N=32768, r=8, p=1, keylen=64`, sal aleatório de 16 bytes. Comparação em tempo constante. Sessão opaca de 32 bytes em cookie `HttpOnly`, `SameSite=Strict`, `Secure` automático em HTTPS, TTL de 8 horas.

2. **Proteção do banco — implementado.**
   Local: `data/qyzhub.sqlite` e `data/key-pepper.txt` ficam fora de `public/`; o servidor estático resolve caminhos apenas dentro de `public/` e rejeita traversal. Produção: as tabelas do Supabase têm RLS ligado sem policies, então `anon` e `authenticated` não leem nada; a API usa exclusivamente a `service_role`, que fica só em variável de ambiente do servidor. Todas as consultas usam parâmetros vinculados (`prepare(...)` no SQLite, filtros `eq.` codificados no PostgREST); nenhuma concatenação de SQL com entrada do usuário.

3. **HTTPS — implementado (opt-in).**
   `FORCE_HTTPS=true` redireciona qualquer requisição HTTP para HTTPS com `308`. Quando a requisição já é HTTPS (socket TLS ou `X-Forwarded-Proto: https`), o servidor envia `Strict-Transport-Security: max-age=31536000; includeSubDomains`. Em `127.0.0.1` o padrão é HTTP local, então HSTS fica desligado até haver TLS.

4. **Validação de formulários no servidor — implementado.**
   Todo campo de texto passa por truncamento com limite. Inteiros passam por `clampInt` com faixa e fallback. `contact_url` só aceita `#`, caminho absoluto ou `https://`. `image_url` só aceita `/assets/...` ou `https://`. Título de jogo e nome de plano são obrigatórios. Corpo de requisição tem limite por rota (16 KB a 8 MB).

5. **XSS — implementado.**
   Conteúdo dinâmico no cliente é inserido via `textContent` ou por `escapeHtml()`. CSP restritiva: `script-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`. O script inline da home foi removido e a entrada da página passou a viver em `site.js`, para o CSP rodar sem `unsafe-inline` em script.

6. **Monitoramento de atividade suspeita — implementado.**
   Tabela `events` registra login ok/falha, criação/renovação/banimento/exclusão de key, publicação/ativação de script, validação de loader e alteração de conteúdo. Tabela `attempts` registra cada tentativa de key com IP, dica mascarada, sucesso e motivo. Painel mostra os 100 eventos mais recentes.

7. **Rotas de admin restritas — implementado.**
   `/api/admin/*` exige sessão válida, origem permitida e, em métodos mutantes, CSRF válido. `/admin` serve apenas a casca; os dados só vêm depois do login. `robots` da página administrativa é `noindex, nofollow`.

8. **Variáveis de ambiente — implementado.**
   `.env.example` documenta `PORT`, `HOST`, `ADMIN_PASSWORD`, `PUBLIC_BASE_URL`, `INITIAL_SCRIPT_PATH`, `NODE_ENV` e `FORCE_HTTPS`. O carregador só define a variável se ela ainda não existir no ambiente. Nenhum segredo é impresso em respostas HTTP.

9. **Limite de requisições — implementado.**
   Limitador persistido em SQLite (`rate_events`) por bucket e IP: `login` 8/10 min, `admin` 240/min, `public` 300/min, loader 12/10 min. Ao estourar, responde `429` com `Retry-After`.

10. **Cabeçalhos de segurança — implementado.**
    `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, e HSTS quando HTTPS.

11. **Cookies de sessão — implementado.**
    `qyzhub_session` com `HttpOnly`, `SameSite=Strict`, `Path=/`, `Max-Age` de 8 horas e `Secure` em HTTPS. O token é opaco e o banco guarda apenas o SHA-256 dele.

12. **CSRF — implementado.**
    Token derivado por HMAC-SHA256 do token de sessão, entregue em `/api/admin/check` e no login. Todo `POST`, `PUT` e `DELETE` administrativo exige `X-CSRF-Token`; ausência ou divergência devolve `403`. A origem também é conferida. O logout valida o token quando há sessão.

13. **Links de redefinição com expiração — não aplicável nesta build.**
    Não existe fluxo de redefinição de senha por link. A senha é definida por `ADMIN_PASSWORD` no ambiente. Se um fluxo for adicionado, a regra documentada é: token de 32 bytes, validade de 15 minutos, uso único, hash no banco e invalidação após troca.

14. **Tipos e tamanhos de arquivo — implementado.**
    A API aceita apenas JSON, com limite por rota. O editor de script limita a 8 MB e rejeita conteúdo vazio. O upload de imagem aceita só PNG, JPG, WEBP e GIF até 4 MB, exige sessão e CSRF, confere a assinatura dos bytes e gera nome de arquivo opaco; o envio é binário para não estourar o limite do Vercel, e a leitura pública passa por `/api/asset` com pasta e nome validados; JSON antigo com um SVG disfarçado de PNG continua rejeitado. O importador aceita `.lua` e `.txt`. O servidor estático serve apenas extensões mapeadas em `MIME`; o resto cai em `application/octet-stream`.

15. **Debug desativado em produção — implementado.**
    Com `NODE_ENV=production`, `sendError` não devolve `details` nem stack. O `console.error` fica no log do processo, nunca na resposta.

16. **Dependências vulneráveis — implementado por ausência.**
    O projeto usa apenas módulos nativos do Node (`http`, `fs`, `path`, `crypto`, `node:sqlite`). Não há `node_modules`, então não há árvore de dependências para auditar. Ao adicionar qualquer pacote, rode `npm audit --omit=dev` e trave versões no `package-lock.json`.

17. **Arquivos expostos — implementado.**
    O servidor estático só entrega o que está em `public/`. `data/`, `.env`, `lib/`, `test/`, `SECURITY.md` e `server.js` não têm rota. Tentativas de traversal são bloqueadas por resolução de caminho com prefixo obrigatório.

18. **Segredos no histórico do Git — não aplicável agora, com procedimento.**
    O diretório não é um repositório Git. Antes do primeiro commit, rode `git secrets --scan` ou `gitleaks detect`; mantenha `.env`, `data/` e `*.sqlite` no `.gitignore`. Se um segredo já tiver sido commitado, trate como comprometido: rotacione e reescreva o histórico.

19. **Revogação e substituição de chaves — implementado.**
    Keys podem ser banidas, renovadas e excluídas pelo painel. O pepper fica em `data/key-pepper.txt`; apagar ou trocar o arquivo invalida todas as keys emitidas de uma vez (os hashes deixam de casar), o que é o procedimento de revogação em massa. Reemita as keys depois da troca.

20. **Teste das proteções — implementado.**
    `test/smoke.mjs` sobe uma instância isolada e verifica: headers de segurança, CSP, login, emissão de CSRF, rejeição de mutação sem CSRF, criação de key, validação de key válida, banimento e rejeição posterior, bootstrap administrativo, upload de imagem com assinatura válida e servida pela rota estática, rejeição de conteúdo falsificado e de upload sem sessão, exportação de configuração, criação de snapshot, restauro, importação válida, rejeição de importação inválida e exclusão do snapshot de teste. Rode com `node test/smoke.mjs`.

21. **Relatório das falhas — este arquivo.**
    O que segue na seção de limitações é o que ainda não está coberto por esta build.

## Itens extras da lista

- **Esconder chaves de API — implementado.** Segredos vivem em `.env` e em `data/`, fora do público. O pepper nunca é enviado ao cliente. A API só devolve o código da key no momento da criação, para o administrador copiar.
- **Senhas com hash forte — implementado com scrypt.** Argon2id não existe no runtime nativo do Node e o `npm` está bloqueado nesta máquina; adicionar uma dependência só para Argon2id contraria a decisão de zero dependências. `scrypt` com `N=32768` é o KDF forte disponível sem pacote externo. Se Argon2id for obrigatório, instale `argon2` e troque `passwordDigest`/`verifyPassword`, mantendo o formato versionado do hash para migrar sem perder acesso.
- **Consultas parametrizadas — implementado.** Ver item 2.
- **CORS restrito — implementado por padrão.** Não há `Access-Control-Allow-Origin`. Requisições de escrita conferem `Origin` contra o host da requisição e `PUBLIC_BASE_URL`; origem estranha recebe `403`.
- **Revisão e correções — este relatório.**

## Limitações conhecidas

- **TLS não é terminado pelo Node.** Para HTTPS real, coloque um proxy (Caddy, nginx) na frente, defina `FORCE_HTTPS=true` e `PUBLIC_BASE_URL` com `https://`. O servidor já reconhece `X-Forwarded-Proto`.
- **Rate limit compartilha o banco de dados.** No Supabase a contagem é atômica via função `consume_rate` (PL/pgSQL), então funciona com várias instâncias serverless. No SQLite local vale para instância única.

- **`KEY_PEPPER` é irreversível.** As keys guardadas são HMAC-SHA256 do código normalizado. Trocar o pepper invalida todas as keys existentes de uma vez. Defina uma vez e guarde fora do repositório.

- **`service_role` bypassa RLS.** Se ela vazar, o banco inteiro vaza. Ela só pode existir em variável de ambiente do servidor (Vercel), nunca no front-end e nunca no GitHub.
- **CSRF é derivado da sessão.** Reiniciar o processo não invalida o token enquanto a sessão existir no banco; encerrar a sessão invalida os dois.
- **Sem fluxo de reset de senha.** Ver item 13.
- **Sem WAF e sem detecção por assinatura.** O monitoramento é por evento e por taxa, não por conteúdo malicioso.
- **Backup do banco não automatizado.** No SQLite, copie `data/qyzhub.sqlite` e `data/key-pepper.txt` juntos; sem o pepper, as keys existentes não validam. No Supabase, use **Database → Backups** (backup automático diário) ou `pg_dump`. As rotas `/api/admin/config/*` criam snapshots de textos, jogos e planos em `config_backups`, com restauro transacional pela função `apply_config`.

## Checklist de operação

```powershell
# 1. definir senha forte e ambiente
$env:ADMIN_PASSWORD = "uma-senha-longa-e-unica"
$env:NODE_ENV = "production"

# 2. subir
node server.js

# 3. testar
node test/smoke.mjs

# 4. conferir headers
curl.exe -I http://127.0.0.1:4173/
```

Antes de publicar em qualquer rede: TLS no proxy, `FORCE_HTTPS=true`, senha trocada, `data/` com backup, e `git secrets --scan` se houver repositório.
