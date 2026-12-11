import { and, eq } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { permissionsFor, type Role } from "../auth/permissions";
import { verifyAccessToken } from "../auth/tokens";
import { sessions, users } from "../db/schema";
import { Unauthorized } from "../lib/errors";
import type { AppEnv } from "../types";

/**
 * authenticate: responde "QUEM é você?".
 *
 * 1. Extrai o Bearer token do header Authorization.
 * 2. VERIFICA o JWT (assinatura, algoritmo, exp, nbf, iss, aud). Ver tokens.ts.
 * 3. Recarrega usuário + sessão do BANCO e confere:
 *    - sessão existe, pertence ao usuário, não foi revogada nem expirou;
 *    - usuário ativo;
 *    - authzVersion do token == authzVersion atual.
 *
 * O passo 3 é a resposta para a maior limitação do JWT stateless: um token
 * assinado continua "válido" até expirar, mesmo que o usuário tenha sido
 * desativado, rebaixado de ADMIN ou feito logout. Consultando o banco a cada
 * requisição, a revogação é IMEDIATA. Custo: uma consulta indexada por request
 * (aceitável aqui; em alta escala, cache de poucos segundos no Redis).
 *
 * O papel e as permissões vêm do BANCO, não do token: um claim "role" adulterado
 * não passaria na assinatura, e um "role" antigo não vale mais nada.
 */
export const authenticate = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header("authorization") ?? "";
  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) throw Unauthorized();

  const { db, env } = c.get("deps");
  const claims = await verifyAccessToken(env, token);

  const [row] = await db
    .select({ user: users, session: sessions })
    .from(users)
    .innerJoin(sessions, and(eq(sessions.userId, users.id), eq(sessions.id, claims.sid)))
    .where(eq(users.id, claims.sub))
    .limit(1);

  if (!row || row.session.revokedAt || row.session.expiresAt <= new Date()) {
    throw Unauthorized("SESSION_REVOKED", "Sessão encerrada. Faça login novamente.");
  }
  if (row.user.status !== "active") throw Unauthorized("SESSION_REVOKED", "Sessão encerrada. Faça login novamente.");
  if (row.user.authzVersion !== claims.ver || row.user.organizationId !== claims.org) {
    // Papel, senha ou status mudaram depois da emissão: o token carrega um retrato desatualizado.
    throw Unauthorized("AUTHZ_STALE", "Suas permissões mudaram. Faça login novamente.");
  }

  const role = row.user.role as Role;
  c.set("auth", {
    id: row.user.id,
    organizationId: row.user.organizationId,
    email: row.user.email,
    name: row.user.name,
    role,
    permissions: permissionsFor(role),
    sessionId: row.session.id,
  });
  await next();
});
