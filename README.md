# Pulse Pathway Simulator

Implement exactly the screenshot and nothing else

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/689a3636-ca81-47bf-a154-18ffe2f5815e).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
cp .env.example .env   # gere um JWT_ACCESS_SECRET próprio
npm run db:seed        # banco local fictício em .data/pglite
npm run dev            # http://localhost:8090
npm test
```

## Autenticação e autorização

A aplicação tem login com JWT (access token em memória + refresh token rotativo em cookie HttpOnly),
RBAC com três perfis (DOCTOR, MANAGER, ADMIN), isolamento por organização e verificação de dono nos laudos.
Documentação didática, matriz de autorização e revisão de segurança em [`docs/seguranca/`](docs/seguranca/README.md).

> Ambiente atual: **somente local**. O build do GitHub Pages é estático e não executa a API.
