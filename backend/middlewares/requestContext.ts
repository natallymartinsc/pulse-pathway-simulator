import { randomUUID } from "node:crypto";
import { createMiddleware } from "hono/factory";
import { AppError } from "../lib/errors";
import type { AppEnv } from "../types";

/** requestId para correlacionar log e resposta, e IP do cliente. */
export const requestContext = createMiddleware<AppEnv>(async (c, next) => {
  c.set("requestId", randomUUID());
  // X-Forwarded-For pode ser forjado por qualquer cliente. Só é confiável quando
  // existe um proxy reverso NOSSO na frente (ALB, Nginx) que sobrescreve o header.
  const forwarded = c.get("deps").env.TRUST_PROXY ? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() : undefined;
  c.set("ip", forwarded || "local");
  c.header("X-Request-Id", c.get("requestId"));
  await next();
});

/**
 * Proteção CSRF para as rotas que usam o COOKIE de refresh (refresh/logout).
 *
 * CSRF = um site malicioso faz o navegador da vítima enviar uma requisição
 * com os cookies dela. Camadas:
 * 1. Cookie SameSite=Strict: o navegador nem envia o cookie em requisições
 *    iniciadas por outro site.
 * 2. Verificação de Origin: o navegador sempre envia Origin em POSTs e o
 *    JavaScript não consegue forjá-lo. Origin diferente do nosso => 403.
 * As rotas com Bearer token não precisam disso: o navegador não anexa o header
 * Authorization sozinho, só o nosso JavaScript faz isso.
 */
export const requireSameOrigin = createMiddleware<AppEnv>(async (c, next) => {
  const origin = c.req.header("origin");
  if (!origin || origin !== c.get("deps").env.APP_ORIGIN) {
    throw new AppError(403, "CSRF_REJECTED", "Origem da requisição não permitida.");
  }
  await next();
});
