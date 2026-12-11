# CardioTriagem (Pulse Pathway Simulator)

Simulador de uma central de laudos de eletrocardiograma (ECG). Os exames chegam, um serviço de IA aponta
achados suspeitos, um motor de regras define a prioridade (P0 a P3) e os médicos atendem a fila por ordem
de urgência, respeitando o prazo (SLA) de cada prioridade.

> [!WARNING]
> **Ambiente de demonstração.** Pacientes, exames, sinais de ECG e resultados da IA são **fictícios e
> gerados por código**. A IA é simulada e as regras de prioridade são exemplos, não protocolos clínicos
> validados. Não use dados reais de pacientes.

## Sumário

- [Funcionalidades](#funcionalidades)
- [Stack](#stack)
- [Arquitetura](#arquitetura)
- [Estrutura de pastas](#estrutura-de-pastas)
- [Como rodar localmente](#como-rodar-localmente)
- [Scripts](#scripts)
- [Testes](#testes)
- [Deploy](#deploy)
- [Desenvolvimento com o Lovable](#desenvolvimento-com-o-lovable)

## Funcionalidades

| Tela | Rota | Quem acessa |
|---|---|---|
| Visão geral da central (dashboard) | `/` | Todos os perfis |
| Fila de ECGs, ordenada por prioridade e tempo de espera | `/fila` | Todos os perfis |
| Visualização do ECG (12 derivações), laudo e assinatura | `/ecg/:id` | Todos os perfis (laudar e assinar: médico) |
| Exames laudados | `/laudados` | Todos os perfis |
| Pacientes | `/pacientes` | Todos os perfis |
| Análises de IA | `/ia` | Todos os perfis |
| Indicadores (tempos de resposta, volume) | `/indicadores` | Gestão e admin |
| Configurações (regras de prioridade, SLA) | `/configuracoes` | Gestão (só leitura) e admin (edição) |
| Login, recuperação e redefinição de senha | `/login`, `/redefinir-senha` | Público |

Cada rota checa a permissão do usuário antes de abrir. A API confere de novo em cada requisição. O detalhe
de quem pode o quê está na [matriz de autorização](docs/seguranca/02-autorizacao-e-api.md).

## Stack

Tudo é **TypeScript**, num único projeto: o mesmo servidor Node entrega as páginas e a API.

### Frontend

| Tecnologia | Para quê |
|---|---|
| [React 19](https://react.dev) | Interface |
| [TanStack Start](https://tanstack.com/start) + [TanStack Router](https://tanstack.com/router) | Framework full-stack com SSR e rotas baseadas em arquivos (`src/routes/`), com guardas de permissão em cada rota |
| [TanStack Query](https://tanstack.com/query) | Busca e cache dos dados da API. A fila se atualiza sozinha a cada 10 s |
| [Tailwind CSS 4](https://tailwindcss.com) | Estilos |
| [shadcn/ui](https://ui.shadcn.com) + [Radix UI](https://www.radix-ui.com) | Componentes acessíveis (botões, diálogos, tabelas…), em `src/components/ui/` |
| [lucide-react](https://lucide.dev) | Ícones |
| [Recharts](https://recharts.org) | Gráficos dos indicadores |
| [React Hook Form](https://react-hook-form.com) + [Zod](https://zod.dev) | Formulários e validação |
| [Sonner](https://sonner.emilkowal.ski) | Notificações (toasts) |

### Backend (API)

| Tecnologia | Para quê |
|---|---|
| [Hono](https://hono.dev) | API REST em `/api/*`, montada dentro do TanStack Start (`src/routes/api/$.ts`) |
| [Zod](https://zod.dev) | Validação de toda entrada da API (corpo, parâmetros, query) |
| [Drizzle ORM](https://orm.drizzle.team) + drizzle-kit | Acesso ao banco e migrations SQL versionadas (`drizzle/`) |
| [PGlite](https://pglite.dev) | Postgres embutido, gravado em `.data/pglite`. Não precisa instalar banco. O mesmo schema roda num Postgres real |

### Autenticação e segurança

| Tecnologia | Para quê |
|---|---|
| [jose](https://github.com/panva/jose) | JWT de acesso (HS256, 10 min), conferindo emissor, público e expiração |
| [Argon2id](https://github.com/napi-rs/node-rs) (`@node-rs/argon2`) | Hash de senhas, com os parâmetros mínimos da OWASP |
| Cookie HttpOnly | Token de renovação (7 dias), trocado a cada uso e guardado no banco só como hash |

Além disso: permissões por perfil (médico, gestão, admin), isolamento entre organizações, verificação de
dono do laudo, bloqueio após 5 senhas erradas, limite de requisições, proteção contra CSRF e registro de
auditoria. O token de acesso fica só na memória do navegador, nunca no `localStorage`. A explicação
completa está em [`docs/seguranca/`](docs/seguranca/README.md).

### Domínio (ECG)

| Módulo | O que faz |
|---|---|
| [`priority-engine.ts`](shared/ecg/priority-engine.ts) | Motor de prioridade: transforma os achados da IA em P0–P3 (ou NC, não classificado) por regras configuráveis. Cada prioridade tem um SLA (P0: 10 min … P3: 8 h). Um exame que espera além do SLA sobe de nível, para nenhum ficar esquecido na fila |
| [`ai-adapter.ts`](shared/ecg/ai-adapter.ts) | Contrato com o serviço de IA. Hoje usa um adaptador **simulado**; para ligar um modelo real, basta trocar por um adaptador HTTP sem mexer nas telas |
| [`signal.ts`](shared/ecg/signal.ts) | Gera sinais de ECG sintéticos de 12 derivações para a visualização. Não são dados fisiológicos reais |

### Ferramentas

[Vite 8](https://vite.dev) (build e servidor de desenvolvimento) · [Vitest](https://vitest.dev) +
Testing Library (testes) · ESLint + Prettier · [Lovable](https://lovable.dev) (editor visual conectado ao
repositório) · GitHub Actions (deploy).

## Arquitetura

```mermaid
flowchart LR
  subgraph Navegador
    UI[React + TanStack Router<br/>telas e guardas de rota] --> Q[TanStack Query]
    Q --> AF[apiFetch<br/>token em memória]
  end
  subgraph Servidor Node
    TS[TanStack Start<br/>SSR + /api/*] --> H[API Hono]
    H --> MW[autenticar → autorizar → validar]
    MW --> SV[serviços<br/>exames, usuários, métricas]
    SV --> PE[motor de prioridade]
    SV --> AI[adaptador de IA<br/>simulado]
    SV --> DB[(PGlite / Postgres<br/>Drizzle ORM)]
  end
  AF -- HTTP /api/* --> TS
```

O código do servidor (banco, Argon2, segredos) só é carregado no servidor. Ele nunca entra no pacote
JavaScript enviado ao navegador.

## Estrutura de pastas

O código está dividido em três camadas:

```text
src/                     # FRONTEND (o app do TanStack Start; o Lovable edita aqui)
├── routes/              #   rotas: cada arquivo é uma URL
│   ├── _app/            #     telas logadas: dashboard, fila, ECG, laudados…
│   ├── api/$.ts         #     ponte de /api/* para o backend (único ponto de contato)
│   └── login.tsx …      #     telas públicas
├── components/
│   ├── ecg/             #   componentes do domínio (layout, visualizador de ECG)
│   └── ui/              #   componentes base (shadcn/ui)
└── lib/
    ├── api/             #   cliente HTTP e hooks do TanStack Query
    └── auth/            #   sessão no navegador, login/logout, guardas de rota

backend/                 # BACKEND (API Hono)
├── app.ts               #   montagem da API
├── auth/                #   JWT, senhas, sessões, permissões
├── middlewares/         #   autenticação, autorização, validação, rate limit
├── modules/             #   rotas e serviços: auth, exams, users, metrics, settings
├── db/                  #   schema Drizzle, conexão, seed
└── test/                #   testes de segurança e autorização

shared/                  # COMPARTILHADO (usado pelo frontend e pelo backend)
├── ecg/                 #   motor de prioridade, contrato da IA, sinal sintético, tipos
└── api/types.ts         #   formato dos dados trocados pela API

drizzle/                 # Migrations SQL geradas
scripts/seed.ts          # Popula o banco local com dados fictícios
docs/seguranca/          # Documentação de autenticação e autorização
```

Regras entre as camadas (o `npm run lint` acusa erro se alguma for quebrada):

- **`src/` não importa `backend/`.** O frontend fala com a API só por HTTP (`/api/*`). A exceção é a ponte
  `src/routes/api/$.ts`, que carrega o backend apenas no servidor.
- **`backend/` não importa `src/`.**
- **`shared/` não importa nenhum dos dois.** Contém só lógica pura e tipos.

Nos imports, use os atalhos `@/…` (frontend), `@backend/…` e `@shared/…`.

Hoje o frontend e o backend sobem juntos no mesmo servidor (`npm run dev`). Isso mantém o cookie de sessão
e a proteção contra CSRF simples, porque tudo está no mesmo endereço. Se um dia a API precisar rodar
separada (por exemplo, na AWS), o `backend/` já é uma API Hono independente: basta um ponto de entrada
próprio em Node, sem mexer na lógica.

## Como rodar localmente

Requisito: [Node.js 22](https://nodejs.org) ou mais recente (com npm). Não precisa instalar banco de dados.

```powershell
npm install
Copy-Item .env.example .env   # no Linux/macOS: cp .env.example .env
```

No `.env`, defina:

- `JWT_ACCESS_SECRET`: um segredo aleatório. Gere com
  `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
- `SEED_PASSWORD`: a senha dos usuários de demonstração, com no mínimo 12 caracteres. Se ficar vazia, o seed
  gera uma senha e a grava em `.data/seed-credentials.txt`.

```powershell
npm run db:seed   # cria o banco em .data/pglite com 2 organizações fictícias
npm run dev       # http://localhost:8090
```

### Usuários de demonstração

Todos usam a senha do `SEED_PASSWORD`.

| E-mail | Perfil | Organização |
|---|---|---|
| `medica@ufcspa.edu.br`, `medico@ufcspa.edu.br` | Médico | Alfa |
| `gestora@ufcspa.edu.br` | Gestão | Alfa |
| `admin@ufcspa.edu.br` | Admin | Alfa |
| `inativo@ufcspa.edu.br` | Médico desativado (o login falha de propósito) | Alfa |
| `medica.beta@ufcspa.edu.br`, `admin.beta@ufcspa.edu.br` | Médico / Admin | Beta (para testar o isolamento entre organizações) |

O seed só roda num banco vazio e nunca apaga dados. Para recomeçar do zero, pare o servidor, apague (ou
renomeie) a pasta `.data/pglite` e rode `npm run db:seed` de novo. Os e-mails de "esqueci minha senha" não
são enviados: ficam em `.data/outbox/`.

## Scripts

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento em http://localhost:8090 |
| `npm run build` | Build de produção |
| `npm run preview` | Serve o build localmente |
| `npm test` | Roda todos os testes |
| `npm run test:security` | Só os testes do backend (autenticação e autorização) |
| `npm run db:seed` | Popula o banco local com dados fictícios |
| `npm run db:generate` | Gera uma migration depois de mudar `backend/db/schema.ts` |
| `npm run lint` | ESLint |
| `npm run format` | Prettier |

## Testes

`npm test` roda 125 testes com Vitest:

- **Backend:** login, renovação e revogação de sessão, bloqueio por força bruta, permissões por perfil,
  isolamento entre organizações e dono do laudo. Cada teste usa um banco em memória.
- **Frontend:** cliente HTTP (renovação automática do token e garantia de que ele não vai para o
  `localStorage`) e navegação entre rotas.
- **Domínio:** motor de prioridade (regras, SLA e escalonamento por tempo de espera).

## Deploy

A cada push na `main`, o GitHub Actions ([`deploy.yml`](.github/workflows/deploy.yml)) publica um **build
estático** no GitHub Pages. Esse build é só o frontend: ele **não roda a API**, então login e dados não
funcionam lá. Por enquanto, a aplicação completa roda **somente localmente**. A preparação para hospedar
a API (por exemplo, na AWS) está em
[`03-revisao-de-seguranca.md`](docs/seguranca/03-revisao-de-seguranca.md).

## Desenvolvimento com o Lovable

O projeto foi criado no [Lovable](https://lovable.dev) e continua conectado a ele pelo
[editor do projeto](https://lovable.dev/projects/689a3636-ca81-47bf-a154-18ffe2f5815e). Alterações feitas
no Lovable viram commits neste repositório, e commits enviados à branch conectada aparecem no editor.

> [!IMPORTANT]
> Não reescreva o histórico já publicado (`push --force`, rebase ou amend de commits enviados). Isso
> reescreve o histórico também no Lovable e pode fazer o projeto perder versões.
