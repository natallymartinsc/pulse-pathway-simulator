import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { secureHeaders } from "hono/secure-headers";
import { NotFound } from "./lib/errors";
import { errorHandler } from "./middlewares/errorHandler";
import { MemoryRateLimitStore, type RateLimitStore } from "./middlewares/rateLimit";
import { requestContext } from "./middlewares/requestContext";
import { adminRoutes, usersRoutes } from "./modules/users/users.routes";
import { authRoutes } from "./modules/auth/auth.routes";
import { demoRoutes } from "./modules/demo/demo.routes";
import { examsRoutes } from "./modules/exams/exams.routes";
import { metricsRoutes } from "./modules/metrics/metrics.routes";
import { settingsRoutes } from "./modules/settings/settings.routes";
import type { AppEnv, Deps } from "./types";

/** Limite de corpo das requisições (JSON). */
export const MAX_BODY_BYTES = 100 * 1024;

/**
 * Monta a API. Recebe as dependências (banco, configuração, e-mail) em vez de
 * importá-las: nos testes passamos um banco em memória e chamamos app.request()
 * sem subir servidor nenhum.
 *
 * Pipeline de toda requisição:
 *   deps -> requestContext (id, IP) -> headers de segurança -> no-store
 *   -> limite de corpo -> rota (authenticate -> authorize -> validate -> handler)
 *   -> errorHandler (qualquer exceção)
 *
 * CORS: NÃO habilitado de propósito. Front e API são servidos pela MESMA origem,
 * então nenhum outro site precisa ler nossas respostas. Sem cabeçalhos CORS, o
 * navegador bloqueia leituras cross-origin. Se um dia o front ficar em outro
 * domínio, libere SOMENTE essa origem (nunca "*" junto com credenciais).
 */
export function createApp(deps: Deps, opts: { rateLimitStore?: RateLimitStore } = {}) {
  const limits = opts.rateLimitStore ?? new MemoryRateLimitStore();
  const app = new Hono<AppEnv>().basePath("/api");

  app.use("*", async (c, next) => {
    c.set("deps", deps);
    await next();
  });
  app.use("*", requestContext);
  app.use("*", secureHeaders({
    contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] }, // respostas JSON não carregam nada
    xFrameOptions: "DENY",
    referrerPolicy: "no-referrer",
    strictTransportSecurity: deps.env.COOKIE_SECURE ? "max-age=31536000; includeSubDomains" : false,
  }));
  app.use("*", async (c, next) => {
    await next();
    // Dados clínicos e tokens nunca devem ficar em cache de navegador/proxy.
    c.header("Cache-Control", "no-store");
    c.header("Pragma", "no-cache");
  });
  // Corpo acima de 100 KB é recusado (413) antes de qualquer parse: evita abuso de memória.
  app.use("*", bodyLimit({ maxSize: MAX_BODY_BYTES }));

  app.route("/auth", authRoutes(limits));
  app.route("/", examsRoutes());
  app.route("/settings", settingsRoutes());
  app.route("/metrics", metricsRoutes());
  app.route("/users", usersRoutes());
  app.route("/admin", adminRoutes());
  app.route("/demo", demoRoutes());

  app.get("/health", (c) => c.json({ ok: true }));
  app.notFound(() => {
    throw NotFound("Rota não encontrada.");
  });
  app.onError(errorHandler);
  return app;
}

export type App = ReturnType<typeof createApp>;
