# 2. Autorização, arquitetura e API

## Pipeline de uma requisição

```mermaid
flowchart TD
  R[Requisição /api/*] --> BR[Ponte TanStack → Hono<br/>corpo lido em streaming, corta em 100 KB]
  BR --> RC[requestContext: requestId, IP]
  RC --> SH[secureHeaders + Cache-Control: no-store]
  SH --> BL[bodyLimit 100 KB]
  BL --> AU[authenticate<br/>JWT + sessão + usuário no banco]
  AU --> AZ[authorize / authorizeAny / authorizeRoles<br/>RBAC por permissão]
  AZ --> VR[validateRequest<br/>Zod .strict: params, query, body]
  VR --> RS[authorizeResource / service<br/>escopo da organização + dono no WHERE]
  RS --> H[Handler]
  AU -. erro .-> EH[errorHandler<br/>JSON padronizado, sem stack]
  AZ -. erro .-> EH
  VR -. erro .-> EH
  RS -. erro .-> EH
```

## As três camadas de autorização

1. **Função (RBAC)**: *este perfil pode laudar?* Mapa único em `src/server/auth/permissions.ts`.
   Rotas checam **permissões**, não `role === "ADMIN"`. Deny by default: o que não está no mapa é negado.
2. **Escopo (multi-tenant)**: toda consulta filtra `organization_id = <organização do token>`
   **dentro do SQL**. Não buscamos tudo para filtrar depois em memória.
3. **Objeto (ownership)**: ações de dono colocam a condição no próprio `UPDATE`:

```ts
// src/server/modules/exams/exams.service.ts
await db.update(exams).set({ report: ... })
  .where(and(
    eq(exams.id, examId),
    eq(exams.organizationId, auth.organizationId), // escopo
    eq(exams.assignedTo, auth.id),                  // dono (vem do TOKEN, nunca do body)
    eq(exams.status, "em_laudo"),                   // estado
  ));
```

Conferir e gravar numa única instrução elimina a janela "verifiquei e depois gravei" (TOCTOU) e
resolve corridas (dois médicos assumindo o mesmo exame: um recebe 204, o outro 409).

## Matriz de autorização

✅ permitido · ❌ 403 · 👤 somente se for o dono (responsável pelo exame) · 🏢 somente na própria organização (outra organização = 404)

| Ação | Rota | DOCTOR | MANAGER | ADMIN |
|---|---|:-:|:-:|:-:|
| Ver fila, dashboard, laudos, pacientes | `GET /api/central` | ✅🏢 | ✅🏢 | ✅🏢 |
| Detalhe do exame | `GET /api/exams/:id` | ✅🏢 | ✅🏢 | ✅🏢 |
| Assumir exame | `POST /api/exams/:id/assume` | ✅🏢 | ❌ | ❌ |
| Liberar exame | `POST /api/exams/:id/release` | 👤🏢 | ✅🏢 | ✅🏢 |
| Rascunho / finalizar laudo | `PUT .../report`, `POST .../finalize` | 👤🏢 | ❌ | ❌ |
| Assinar laudo | `POST /api/exams/:id/sign` | 👤🏢 | ❌ | ❌ |
| Alterar prioridade (com justificativa) | `POST /api/exams/:id/priority` | ✅🏢 | ✅🏢 | ❌ |
| Ciência de alerta crítico | `POST /api/exams/:id/ack` | ✅🏢 | ✅🏢 | ❌ |
| Indicadores | `GET /api/metrics` | ❌ | ✅🏢 | ✅🏢 |
| Ler configurações | `GET /api/settings` | ❌ | ✅🏢 | ✅🏢 |
| Alterar regras e prazos | `PUT /api/settings` | ❌ | ❌ | ✅🏢 |
| Simular IA indisponível / chegada de exame | `PUT /api/settings/ai`, `POST /api/demo/exams` | ❌ | ✅🏢 | ✅🏢 |
| Gerenciar usuários | `/api/admin/users` | ❌ | ❌ | ✅🏢 (exceto a si mesmo) |
| Trilha de auditoria | `GET /api/admin/audit` | ❌ | ❌ | ✅🏢 |
| Ver perfil de usuário | `GET /api/users/:id` | só o próprio | só o próprio | ✅🏢 |
| Alterar o próprio nome | `PATCH /api/users/me` | ✅ (só `name`) | ✅ | ✅ |

Least privilege: o ADMIN gerencia a plataforma, mas **não lauda**: mais poder administrativo não implica
poder clínico. Esta matriz é verificada linha a linha em `src/server/test/authorization.test.ts`.

## Frontend: rotas protegidas

| Arquivo | Papel |
|---|---|
| `src/routes/_app.tsx` | Layout protegido (`beforeLoad: requireAuth`, `ssr: false`). Sem sessão → `/login?redirect=...` |
| `src/routes/_app/*.tsx` | Cada página declara `beforeLoad: requirePermission("...")`. Sem permissão → `/acesso-negado` |
| `src/lib/auth/session.ts` | Estado de autenticação; access token só em memória; logout sincronizado entre abas (BroadcastChannel) |
| `src/lib/api/client.ts` | `apiFetch`: Bearer, refresh single-flight, repete a requisição uma vez |
| `src/components/ecg/AppShell.tsx` | Menu filtrado por permissão, logout e "sair de todos os dispositivos" |
| `src/routes/login.tsx` | Login + "esqueci a senha"; `redirect` só aceita caminhos internos (anti open-redirect) |

**As guardas do frontend são conveniência, não segurança.** Esconder um botão não impede ninguém de
chamar a API com `curl`. Toda regra existe primeiro no backend; o frontend apenas a espelha.

## Exemplos de requisições (PowerShell)

Use a mesma sessão para guardar o cookie de refresh:

```powershell
$s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$body = @{ email = "medica@ufcspa.edu.br"; password = "<sua SEED_PASSWORD>" } | ConvertTo-Json
$r = Invoke-RestMethod http://localhost:8090/api/auth/login -Method Post -ContentType application/json -Body $body -WebSession $s
$h = @{ Authorization = "Bearer $($r.accessToken)" }
```

```powershell
Invoke-RestMethod http://localhost:8090/api/central -Headers $h
```

```powershell
Invoke-RestMethod http://localhost:8090/api/metrics -Headers $h   # médica: 403
```

```powershell
Invoke-RestMethod http://localhost:8090/api/auth/refresh -Method Post -WebSession $s -Headers @{ Origin = "http://localhost:8090" }
```

Formato padrão de erro:

```json
{ "error": { "code": "FORBIDDEN", "message": "Você não tem permissão para esta ação.", "requestId": "..." } }
```

O `requestId` também vai no header `X-Request-Id` e no log do servidor, para correlacionar.
