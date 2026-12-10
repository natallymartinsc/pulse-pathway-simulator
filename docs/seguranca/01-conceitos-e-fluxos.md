# 1. Conceitos e fluxos de autenticação

> Leitura de 15 minutos. Cada conceito aponta para o arquivo onde ele foi implementado.

## Autenticação × autorização

| | Pergunta | Onde | Erro quando falha |
|---|---|---|---|
| **Autenticação** | *Quem é você?* | `src/server/middlewares/authenticate.ts` | **401** Unauthorized |
| **Autorização** | *Você pode fazer ISTO, NESTE recurso?* | `src/server/middlewares/authorize.ts` + services | **403** Forbidden ou **404** Not Found |

Ter um JWT válido **não** significa poder fazer qualquer coisa. O token só prova a identidade;
cada rota ainda verifica a permissão (RBAC) e, quando há um recurso específico na URL, se ele
pertence ao escopo do usuário (organização) e, em ações de dono, se o usuário é o responsável.

## JWT: assinar, decodificar e verificar não são a mesma coisa

Um JWT tem três partes em Base64URL: `header.payload.assinatura`.

- **Decodificar**: ler o payload. É só Base64. Qualquer pessoa faz isso (ex.: jwt.io). **Não prova nada.**
- **Assinar**: o servidor calcula `HMAC-SHA256(header.payload, segredo)`. Só quem tem o segredo produz uma assinatura válida.
- **Verificar**: recalcular a assinatura e conferir, além dela: algoritmo permitido, `exp`, `nbf`, `iss`, `aud`.
  Só depois disso o conteúdo é confiável. Implementado em `src/server/auth/tokens.ts`.

```mermaid
flowchart LR
  T[Token recebido] --> A{Algoritmo == HS256?}
  A -- não: alg none, HS512, RS256... --> X[401 TOKEN_INVALID]
  A -- sim --> S{Assinatura confere?}
  S -- não: payload adulterado / outro segredo --> X
  S -- sim --> C{exp, nbf, iss, aud válidos?}
  C -- expirado --> E[401 TOKEN_EXPIRED<br/>cliente tenta refresh]
  C -- outro inválido --> X
  C -- sim --> D{Sessão e usuário no BANCO<br/>ativos e versão igual?}
  D -- não --> R[401 SESSION_REVOKED / AUTHZ_STALE]
  D -- sim --> OK[Identidade confiável em c.get auth]
```

**Por que conferir o banco se o JWT já é assinado?** Um JWT puro ("stateless") continua válido até expirar,
mesmo depois de logout, desativação da conta ou troca de papel. Aqui, cada requisição confere a sessão
(`sid`) e o `authz_version` do usuário. Revogação é imediata, ao custo de uma consulta indexada por requisição.

## Access token × refresh token

| | Access token | Refresh token |
|---|---|---|
| Formato | JWT HS256 | Opaco (32 bytes aleatórios) |
| Duração | 10 min | 7 dias deslizantes, teto absoluto de 30 dias |
| Onde fica no navegador | **Memória** (variável JS) | **Cookie HttpOnly, Secure, SameSite=Strict, Path=/api/auth** |
| Onde fica no banco | Não fica | Só o **SHA-256** (`refresh_tokens.token_hash`) |
| Enviado como | `Authorization: Bearer ...` | Cookie, automaticamente, só para `/api/auth/*` |
| Se vazar | Vale no máximo 10 min, e é revogável | Rotação + detecção de reuso revoga a sessão |

**Por que não `localStorage`?** Qualquer script da página consegue lê-lo. Um único XSS exfiltraria o token.
Na memória, o token também é acessível a um XSS ativo, mas não sobrevive ao fechamento da aba e não é
lido "de graça" por extensões ou scripts de terceiros carregados depois. O refresh token, em cookie
HttpOnly, nunca é legível por JavaScript.

## Login

```mermaid
sequenceDiagram
  autonumber
  participant B as Navegador
  participant API as API (Hono)
  participant DB as Banco (PGlite)
  B->>API: POST /api/auth/login {email, senha}
  API->>API: validateRequest (Zod strict) + rate limit (IP e e-mail)
  API->>DB: busca usuário pelo e-mail
  alt e-mail não existe
    API->>API: verifica senha contra hash "isca" (mesmo tempo de resposta)
    API-->>B: 401 "E-mail ou senha inválidos."
  else senha errada / conta desativada
    API->>DB: incrementa falhas (bloqueio após N)
    API-->>B: 401 "E-mail ou senha inválidos." (mesma mensagem)
  else ok
    API->>DB: cria sessão + refresh token (só o hash)
    API-->>B: 200 {accessToken, user} + Set-Cookie ct_rt (HttpOnly)
  end
```

## Renovação com rotação e detecção de reuso

```mermaid
sequenceDiagram
  autonumber
  participant B as Navegador
  participant API as API
  participant DB as Banco
  B->>API: GET /api/central (Bearer expirado)
  API-->>B: 401 TOKEN_EXPIRED
  B->>API: POST /api/auth/refresh (cookie RT1, Origin)
  API->>API: Origin == APP_ORIGIN? (CSRF)
  API->>DB: UPDATE refresh_tokens SET used_at=now()<br/>WHERE hash=h(RT1) AND used_at IS NULL AND expires_at>now()
  DB-->>API: 1 linha (só UMA requisição concorrente vence)
  API->>DB: cria RT2
  API-->>B: 200 {accessToken novo} + Set-Cookie RT2
  B->>API: repete GET /api/central (Bearer novo)
  Note over B,API: Mais tarde, um atacante com a cópia antiga de RT1...
  B->>API: POST /api/auth/refresh (cookie RT1 já usado)
  API->>DB: UPDATE ... 0 linhas; RT1 tem used_at preenchido
  API->>DB: revoga a SESSÃO inteira (família)
  API-->>B: 401 — atacante e vítima deslogados; vítima faz login de novo
```

Detalhe: se o token antigo reaparece em **menos de 10 s**, é tratado como corrida entre abas (409),
não como roubo. No frontend, `navigator.locks` + uma promise compartilhada garantem **um único refresh**
por vez (`src/lib/api/client.ts`).

## Logout, troca de senha e mudança de papel

| Evento | O que acontece no backend | Efeito |
|---|---|---|
| Logout | Revoga a sessão do cookie | Este dispositivo sai; outros continuam |
| Logout em todos | Revoga todas as sessões + `authz_version++` | Todos os dispositivos saem na hora |
| Troca de senha | Exige senha atual; revoga as OUTRAS sessões; `authz_version++` | Só a sessão atual continua (com token novo) |
| Redefinição de senha | Token de uso único (hash, 30 min); revoga TODAS as sessões | Invasor com senha antiga perde acesso |
| Admin desativa usuário | `status=disabled`, `authz_version++`, revoga sessões | Acesso cai na próxima requisição |
| Admin muda papel | `authz_version++` | Tokens antigos dão 401 `AUTHZ_STALE`; o refresh emite token com o papel novo |

## 401 × 403 × 404 (e 409, 429)

| Status | Quando | Exemplo |
|---|---|---|
| **401** | Não sabemos quem é | Sem token, token adulterado/expirado, sessão revogada |
| **403** | Sabemos quem é, mas não pode | Médico abrindo `/api/admin/users`; médico laudando exame do colega |
| **404** | Recurso não existe **ou está fora do escopo** | Médica da org Beta abrindo um exame da org Alfa |
| **409** | Estado não permite | Assumir exame já assumido; assinar laudo não finalizado |
| **429** | Muitas tentativas | 6ª senha errada em 15 min |

**Por que 404 e não 403 para outra organização?** Um 403 confirmaria que o ID existe. Com 404, a resposta é
idêntica à de um ID inexistente: trocar `/exams/A` por `/exams/B` não revela nada sobre outros clientes.
Já para o exame de um **colega da mesma organização** usamos 403, porque o usuário já vê esse exame na fila;
não há o que esconder, e a mensagem explica o motivo.
