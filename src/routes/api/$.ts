import { createFileRoute } from "@tanstack/react-router";

/**
 * Ponte entre o TanStack Start e a API Hono: toda requisição para /api/* é
 * entregue ao app em src/server. O import é dinâmico para o código do servidor
 * (banco, argon2, segredos) nunca entrar no bundle do navegador.
 */
const handle = async ({ request }: { request: Request }) => {
  const { handleApiRequest } = await import("@/server/index");
  return handleApiRequest(request);
};

export const Route = createFileRoute("/api/$")({
  server: {
    handlers: { GET: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle },
  },
});
