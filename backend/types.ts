import type { Env } from "./config/env";
import type { Db } from "./db/client";
import type { Mailer } from "./lib/mailer";
import type { Permission, Role } from "./auth/permissions";

/** Dependências injetadas no app. Nos testes passamos um banco em memória. */
export interface Deps {
  db: Db;
  env: Env;
  mailer: Mailer;
}

/**
 * Identidade autenticada disponível em `c.get("auth")`.
 * Construída SOMENTE pelo middleware authenticate, a partir do token verificado
 * + dados atuais do banco. Nenhum dado do cliente (body, query, header) entra aqui.
 */
export interface AuthUser {
  id: string;
  organizationId: string;
  email: string;
  name: string;
  role: Role;
  permissions: ReadonlySet<Permission>;
  sessionId: string;
}

export interface AppEnv {
  Variables: {
    deps: Deps;
    auth: AuthUser;
    ip: string;
    requestId: string;
    /** Dados já validados pelo validateRequest. */
    validated: Record<string, unknown>;
    /** Recurso carregado (e autorizado) pelo authorizeResource. */
    resource: unknown;
  };
}
