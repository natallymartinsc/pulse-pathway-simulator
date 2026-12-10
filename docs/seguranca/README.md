# Segurança: autenticação e autorização

Documentação didática da camada de segurança da CardioTriagem.

1. [Conceitos e fluxos](01-conceitos-e-fluxos.md): autenticação × autorização, JWT, access/refresh, login, rotação, logout, 401/403/404
2. [Autorização e API](02-autorizacao-e-api.md): pipeline, RBAC + escopo + dono, **matriz de autorização**, rotas protegidas no front, exemplos HTTP
3. [Revisão de segurança](03-revisao-de-seguranca.md): diagnóstico, controles × testes, `npm audit`, riscos residuais, preparação para AWS

## Arquitetura em uma imagem

```mermaid
flowchart LR
  subgraph Navegador
    UI[React + TanStack Router<br/>guardas de rota] --> AF[apiFetch<br/>Bearer em memória]
  end
  subgraph Servidor Node local
    TS[TanStack Start<br/>src/routes/api/$.ts] --> H[API Hono<br/>src/server/app.ts]
    H --> MW[authenticate → authorize → validate → policy]
    MW --> SV[services]
    SV --> DB[(PGlite / Postgres<br/>.data/pglite)]
  end
  AF -- /api/* --> TS
  AF -. cookie HttpOnly só em /api/auth .-> TS
```

## Rodando localmente

```powershell
npm install
```

```powershell
Copy-Item .env.example .env   # depois gere um JWT_ACCESS_SECRET próprio (instrução no arquivo)
```

```powershell
npm run db:seed               # cria .data/pglite com 2 organizações fictícias
```

```powershell
npm run dev                   # http://localhost:8090
```

```powershell
npm test                      # 125 testes (unidade + segurança), banco em memória
```

Usuários de demonstração (senha = `SEED_PASSWORD` do seu `.env`, ou a gerada em `.data/seed-credentials.txt`):

| E-mail | Perfil | Organização |
|---|---|---|
| `medica@ufcspa.edu.br`, `medico@ufcspa.edu.br` | DOCTOR | Alfa |
| `gestora@ufcspa.edu.br` | MANAGER | Alfa |
| `admin@ufcspa.edu.br` | ADMIN | Alfa |
| `inativo@ufcspa.edu.br` | DOCTOR desativado | Alfa |
| `medica.beta@ufcspa.edu.br`, `admin.beta@ufcspa.edu.br` | DOCTOR / ADMIN | Beta (para testar isolamento) |

E-mails de "esqueci minha senha" ficam em `.data/outbox/`. Para recomeçar do zero, apague a pasta `.data/pglite`
manualmente e rode o seed de novo. O seed nunca apaga dados sozinho.

Alterou o schema (`src/server/db/schema.ts`)? Gere a migration com `npm run db:generate`.
