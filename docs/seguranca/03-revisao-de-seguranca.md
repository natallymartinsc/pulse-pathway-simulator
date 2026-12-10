# 3. Revisão final de segurança

Escopo: autenticação e autorização da CardioTriagem em **ambiente local** (branch `feature/auth-jwt`).
Data da revisão: 09/12/2026.

## Diagnóstico inicial (antes desta mudança)

| # | Problema encontrado | Gravidade |
|---|---|---|
| 1 | Não havia backend, banco nem usuários: todo dado vivia num store em memória no navegador | Crítica |
| 2 | Usuário fixo no código (`CURRENT_USER = "Dra. Helena Duarte"`) | Crítica |
| 3 | `release` liberava exame de qualquer médico (sem verificar dono) | Alta (BOLA) |
| 4 | `finalize`/`sign` não verificavam o responsável pelo exame | Alta (BOLA) |
| 5 | Qualquer pessoa alterava regras de priorização e prazos (sem papel) | Alta |
| 6 | Indicadores calculados no navegador a partir de todos os exames (esconder a tela não protegeria dados) | Média |

## Controles implementados e como foram validados

Todos validados por testes automatizados (`npm test`: 125 testes) **e** por teste de mutação: as
vulnerabilidades de IDOR e BOLA foram reinseridas de propósito e 3 testes falharam, como esperado.
Depois o código foi restaurado.

| Controle | Implementação | Teste |
|---|---|---|
| Hash de senha Argon2id (m=19 MiB, t=2) | `auth/password.ts` | `session.test.ts` › "o banco guarda Argon2id" |
| JWT HS256 com allowlist de algoritmo, `iss`, `aud`, `exp`, `nbf`, `jti` | `auth/tokens.ts` | `auth.test.ts` › 15 cenários (alg none, outro segredo, HS512, payload adulterado, expirado, iss/aud errados, nbf futuro...) |
| Revogação imediata (sessão + `authz_version` conferidas a cada requisição) | `middlewares/authenticate.ts` | logout, logout-all, desativação, troca de papel e de senha |
| Refresh opaco, só hash no banco, rotação atômica, detecção de reuso | `auth/session.service.ts` | `session.test.ts` › rotação, reuso revoga a família, 3 refresh simultâneos → 1 vence |
| Cookie HttpOnly, Secure, SameSite=Strict, Path=/api/auth | `modules/auth/auth.routes.ts` | `auth.test.ts` › flags do cookie |
| CSRF nas rotas de cookie (Origin obrigatório e igual a `APP_ORIGIN`) | `middlewares/requestContext.ts` | sem Origin e Origin forjada → 403 |
| Anti-enumeração (mesma resposta, tempo equalizado, forgot sempre 202) | `auth/auth.service.ts` | respostas idênticas comparadas no teste |
| Força bruta (bloqueio por conta + rate limit por IP e e-mail, `Retry-After`) | `auth.service.ts`, `middlewares/rateLimit.ts` | `auth.test.ts` › "Força bruta" |
| Recuperação de senha (token aleatório, hash, 30 min, uso único, no fragmento #) | `auth.service.ts` | reuso, expiração, revogação de sessões |
| RBAC por permissão, deny by default, least privilege | `auth/permissions.ts`, `middlewares/authorize.ts` | matriz perfil × rota (21 casos) |
| Escopo de organização no SQL (404 fora do escopo) | `modules/*/` | listagem isolada, leitura e 7 escritas cross-org → 404, banco inalterado |
| Ownership no `UPDATE` (sem TOCTOU) | `exams.service.ts` | colega → 403, banco inalterado; corrida de assumir → 204/409 |
| Mass assignment / escalonamento (Zod `.strict()`) | `middlewares/validateRequest.ts` | `role`, `organizationId`, `authzVersion`, `assignedTo`, `version` → 400 |
| Prototype pollution | Zod strict + objeto novo | `__proto__` e `constructor` → 400 |
| Limite de corpo (100 KB), inclusive em streaming na ponte | `app.ts`, `server/index.ts` | 413 nos dois pontos |
| Headers de segurança, `no-store`, sem CORS | `app.ts` | `hardening.test.ts` |
| Erros sem stack/SQL; JSON padronizado com `requestId` | `middlewares/errorHandler.ts` | erro forçado → 500 genérico |
| Logs com redação de senha, token, cookie e Authorization | `lib/logger.ts` | `hardening.test.ts` › "Logs" |
| Auditoria (login, falhas, negações, ações clínicas e administrativas) | `lib/audit.ts` | negação aparece na trilha; trilha isolada por organização |
| Frontend: token só em memória, refresh single-flight, logout limpa cache, sync entre abas, anti open-redirect | `src/lib/auth/*`, `src/lib/api/client.ts` | `client.test.ts` |

Validação manual também feita com o servidor real (`curl` e navegador): rota protegida sem sessão redireciona
para `/login?redirect=...` e credenciais inválidas mostram a mensagem genérica.

## Dependências (`npm audit`)

| Pacote | Severidade | Origem | Situação | Mitigação |
|---|---|---|---|---|
| `vite` 8.1.5 | Alta | **já existia no `main`** | Não atualizado (a correção exige versão fora do intervalo declarado) | Servidor de desenvolvimento agora escuta só em `localhost` (`--host localhost`); não usar `vite dev` exposto em rede |
| `zod` 3.25 | Alta (consumo de memória com coleções enormes) | **já existia no `main`** | Não atualizado (a correção é o Zod 4, mudança incompatível) | Corpo limitado a 100 KB antes do parse; arrays e strings com `.max()` |
| `esbuild` via `drizzle-kit` | Moderada | nova (ferramenta de dev) | Aceito | Só usado para gerar migrations; não sobe servidor |

Recomendação: atualizar `vite` e migrar para `zod` 4 numa tarefa própria, com testes de regressão da interface.

## Riscos residuais (o que esta entrega NÃO resolve)

1. **XSS ainda roubaria a sessão ativa.** O access token em memória está fora do `localStorage`, mas um script
   injetado rodando na página pode chamar a API. Próximo passo: Content-Security-Policy nas **páginas**
   (hoje a CSP estrita está só nas respostas da API), sem `unsafe-inline`.
2. **Rate limit em memória**: zera ao reiniciar e não é compartilhado entre instâncias. Na AWS, trocar o
   `RateLimitStore` por Redis/ElastiCache (a interface já existe).
3. **HS256 com segredo compartilhado**: adequado para um único serviço. Se outros serviços precisarem
   validar tokens, migrar para RS256/EdDSA com chaves em KMS e rotação via `kid`.
4. **Sem MFA.** Para dados de saúde reais, recomenda-se MFA (TOTP/WebAuthn) para todos os perfis.
5. **Assinatura do laudo é simulada** (não é ICP-Brasil).
6. **E-mails de recuperação vão para arquivos** (`.data/outbox`). Na AWS: implementar `Mailer` com SES.
7. **Uma consulta ao banco por requisição** para revogação imediata. Escala bem com índice, mas em alto
   volume vale um cache curto (segundos).
8. **Dados fictícios.** A plataforma ainda não passou por avaliação LGPD, validação clínica nem pentest
   externo, e não deve receber dados reais de pacientes.

## Preparação para AWS (sem implementar agora)

Nada da arquitetura precisa ser reescrito; só trocar implementações atrás de interfaces:

| Hoje (local) | Na AWS | Onde trocar |
|---|---|---|
| PGlite em `.data/pglite` | RDS/Aurora PostgreSQL (`drizzle-orm/node-postgres` + `DATABASE_URL`) | `src/server/db/client.ts` |
| `.env` | Secrets Manager / SSM Parameter Store | variáveis de ambiente, mesmos nomes |
| `FileOutboxMailer` | SES | `src/server/lib/mailer.ts` |
| `MemoryRateLimitStore` | ElastiCache (Redis) | `src/server/middlewares/rateLimit.ts` |
| IP direto | ALB → `TRUST_PROXY=true` | `.env` |
| `COOKIE_SECURE=true` | Mantém (HTTPS no ALB/CloudFront) | — |

O workflow do GitHub Pages foi preservado e **não** publica esta branch: ele só roda em push para `main`,
e o build estático do Pages não executa a API. Hospedar esta versão exige um servidor Node (etapa futura).
