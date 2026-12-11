import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { Permission, Role } from "../auth/permissions";
import { audit } from "../lib/audit";
import { Forbidden, NotFound } from "../lib/errors";
import type { AppEnv } from "../types";

/**
 * Ter um JWT válido NÃO significa poder fazer qualquer coisa.
 * authenticate diz QUEM é; os middlewares abaixo dizem O QUE essa pessoa pode fazer.
 * Sempre rodam DEPOIS de authenticate.
 */

async function deny(c: Context<AppEnv>, reason: string): Promise<never> {
  const auth = c.get("auth");
  await audit(c.get("deps").db, {
    organizationId: auth.organizationId,
    actorId: auth.id,
    actorName: auth.name,
    action: "Acesso negado",
    detail: `${c.req.method} ${new URL(c.req.url).pathname}: ${reason}`,
    ip: c.get("ip"),
  });
  throw Forbidden();
}

/** authorize: exige TODAS as permissões informadas (RBAC por permissão — o padrão preferido). */
export const authorize = (...required: Permission[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const { permissions } = c.get("auth");
    const missing = required.filter((p) => !permissions.has(p));
    if (missing.length) await deny(c, `faltam permissões ${missing.join(", ")}`);
    await next();
  });

/** authorizeAny: exige PELO MENOS UMA das permissões (ex.: dono OU gestão). */
export const authorizeAny = (...options: Permission[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const { permissions } = c.get("auth");
    if (!options.some((p) => permissions.has(p))) await deny(c, `requer uma de ${options.join(", ")}`);
    await next();
  });

/** authorizeRoles: exige um dos perfis. Útil para áreas inteiras (ex.: /api/admin/*). */
export const authorizeRoles = (...roles: Role[]) =>
  createMiddleware<AppEnv>(async (c, next) => {
    if (!roles.includes(c.get("auth").role)) await deny(c, `perfil ${c.get("auth").role} não autorizado`);
    await next();
  });

/**
 * authorizeResource: autorização em nível de OBJETO (contra IDOR/BOLA).
 *
 * Recebe uma "policy" que carrega o recurso JÁ FILTRADO pelo escopo do usuário
 * e devolve o registro, ou null se ele não existir para esse usuário.
 * Responder 404 (e não 403) para recursos de outro escopo esconde até a
 * EXISTÊNCIA do registro: trocar /exams/101 por /exams/102 não revela nada.
 *
 * O recurso carregado fica em c.get("resource") para o handler reaproveitar.
 */
export const authorizeResource = <T>(policy: (c: Context<AppEnv>) => Promise<T | null>) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const resource = await policy(c);
    if (!resource) {
      const auth = c.get("auth");
      await audit(c.get("deps").db, {
        organizationId: auth.organizationId,
        actorId: auth.id,
        actorName: auth.name,
        action: "Acesso a recurso inexistente ou fora do escopo",
        detail: `${c.req.method} ${new URL(c.req.url).pathname}`,
        ip: c.get("ip"),
      });
      throw NotFound();
    }
    c.set("resource", resource);
    await next();
  });
