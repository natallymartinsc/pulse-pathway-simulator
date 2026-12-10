import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Deps } from "../types";
import { passwordResetTokens, users } from "../db/schema";
import { audit } from "../lib/audit";
import { generateOpaqueToken, sha256 } from "../lib/crypto";
import { AppError, BadRequest, Unauthorized } from "../lib/errors";
import { burnPasswordCheck, hashPassword, verifyPassword } from "./password";
import { createSession, revokeAllUserSessions, rotateRefreshToken, type ClientMeta } from "./session.service";
import { signAccessToken } from "./tokens";
import { permissionsFor, type Role } from "./permissions";

type UserRow = typeof users.$inferSelect;

/** Formato público do usuário. Nunca inclui hash, contadores de falha etc. */
export function toPublicUser(user: UserRow) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    organizationId: user.organizationId,
    permissions: [...permissionsFor(user.role as Role)],
  };
}

async function issueTokens(deps: Deps, user: UserRow, sessionId: string) {
  const { token, expiresIn } = await signAccessToken(deps.env, {
    sub: user.id,
    sid: sessionId,
    org: user.organizationId,
    role: user.role,
    ver: user.authzVersion,
  });
  return { accessToken: token, expiresIn, user: toPublicUser(user) };
}

// Mensagem ÚNICA para "e-mail não existe", "senha errada" e "conta desativada":
// a resposta não pode revelar quais e-mails estão cadastrados (enumeração de usuários).
const INVALID_CREDENTIALS = () => Unauthorized("INVALID_CREDENTIALS", "E-mail ou senha inválidos.");

export async function login(deps: Deps, email: string, password: string, meta: ClientMeta) {
  const { db, env } = deps;
  const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);

  if (!user) {
    await burnPasswordCheck(password); // mesmo custo de tempo de um usuário real
    throw INVALID_CREDENTIALS();
  }

  // Bloqueio temporário por conta (defesa em profundidade além do rate limit por IP/e-mail).
  // Usamos 429 genérico, o mesmo que o rate limit devolve para e-mails inexistentes.
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await burnPasswordCheck(password);
    throw new AppError(429, "RATE_LIMITED", "Muitas tentativas. Tente novamente mais tarde.");
  }

  const ok = await verifyPassword(user.passwordHash, password);
  if (!ok || user.status !== "active") {
    if (!ok) {
      const failures = user.failedLoginCount + 1;
      const lock = failures >= env.LOGIN_MAX_ATTEMPTS;
      await db.update(users).set({
        failedLoginCount: lock ? 0 : failures,
        lockedUntil: lock ? new Date(Date.now() + env.LOGIN_LOCK_SECONDS * 1000) : user.lockedUntil,
      }).where(eq(users.id, user.id));
    }
    await audit(db, { organizationId: user.organizationId, actorId: user.id, actorName: user.name, action: ok ? "Login negado: conta desativada" : "Login falhou: senha incorreta", ip: meta.ip });
    throw INVALID_CREDENTIALS();
  }

  await db.update(users).set({ failedLoginCount: 0, lockedUntil: null }).where(eq(users.id, user.id));
  const { sessionId, refreshToken } = await createSession(db, env, user.id, meta);
  await audit(db, { organizationId: user.organizationId, actorId: user.id, actorName: user.name, action: "Login realizado", targetType: "session", targetId: sessionId, ip: meta.ip });
  return { ...(await issueTokens(deps, user, sessionId)), refreshToken };
}

export async function refresh(deps: Deps, presentedRefreshToken: string, meta: ClientMeta) {
  const { user, sessionId, refreshToken } = await rotateRefreshToken(deps.db, deps.env, presentedRefreshToken, meta);
  return { ...(await issueTokens(deps, user, sessionId)), refreshToken };
}

/**
 * Troca de senha: exige a senha atual (impede que alguém com a sessão aberta
 * na sua máquina troque sua senha), encerra as OUTRAS sessões e incrementa
 * authzVersion (tokens antigos param de valer na hora).
 */
export async function changePassword(deps: Deps, userId: string, sessionId: string, current: string, next: string, meta: ClientMeta) {
  const { db } = deps;
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || !(await verifyPassword(user.passwordHash, current))) {
    throw BadRequest("Senha atual incorreta.");
  }
  const [updated] = await db.update(users).set({
    passwordHash: await hashPassword(next),
    passwordChangedAt: sql`now()`,
    authzVersion: sql`${users.authzVersion} + 1`,
    updatedAt: sql`now()`,
  }).where(eq(users.id, userId)).returning();
  await revokeAllUserSessions(db, userId, "password_changed", sessionId);
  await audit(db, { organizationId: user.organizationId, actorId: user.id, actorName: user.name, action: "Senha alterada; outras sessões encerradas", ip: meta.ip });
  return issueTokens(deps, updated, sessionId); // a sessão atual continua, com token novo
}

/**
 * Recuperação de senha. A resposta é SEMPRE a mesma, exista ou não o e-mail
 * (sem enumeração). O token é de uso único, expira rápido e só o hash fica no banco.
 */
export async function requestPasswordReset(deps: Deps, email: string, meta: ClientMeta) {
  const { db, env, mailer } = deps;
  const [user] = await db.select().from(users).where(eq(users.email, email.toLowerCase())).limit(1);
  if (!user || user.status !== "active") return;

  const token = generateOpaqueToken();
  await db.insert(passwordResetTokens).values({
    userId: user.id,
    tokenHash: sha256(token),
    expiresAt: new Date(Date.now() + env.PASSWORD_RESET_TTL_SECONDS * 1000),
  });
  // O token vai no FRAGMENTO (#): navegadores não enviam o fragmento ao servidor
  // nem no Referer, então ele não aparece em logs de acesso de proxies.
  const link = `${env.APP_ORIGIN}/redefinir-senha#token=${token}`;
  await mailer.send({
    to: user.email,
    subject: "CardioTriagem: redefinição de senha",
    text: `Para criar uma nova senha, acesse (válido por ${Math.round(env.PASSWORD_RESET_TTL_SECONDS / 60)} minutos):\n${link}\n\nSe não foi você, ignore esta mensagem.`,
  });
  await audit(db, { organizationId: user.organizationId, actorId: user.id, actorName: user.name, action: "Redefinição de senha solicitada", ip: meta.ip });
}

export async function resetPassword(deps: Deps, token: string, newPassword: string, meta: ClientMeta) {
  const { db } = deps;
  // Consumo atômico: o mesmo token não pode ser usado duas vezes nem em paralelo.
  const [consumed] = await db.update(passwordResetTokens)
    .set({ usedAt: sql`now()` })
    .where(and(eq(passwordResetTokens.tokenHash, sha256(token)), isNull(passwordResetTokens.usedAt), gt(passwordResetTokens.expiresAt, sql`now()`)))
    .returning({ userId: passwordResetTokens.userId });
  if (!consumed) throw BadRequest("Link inválido ou expirado. Solicite uma nova redefinição.");

  const [user] = await db.update(users).set({
    passwordHash: await hashPassword(newPassword),
    passwordChangedAt: sql`now()`,
    authzVersion: sql`${users.authzVersion} + 1`,
    failedLoginCount: 0,
    lockedUntil: null,
    updatedAt: sql`now()`,
  }).where(eq(users.id, consumed.userId)).returning();
  // Quem estava usando a senha antiga (inclusive um invasor) perde o acesso.
  await revokeAllUserSessions(db, consumed.userId, "password_reset");
  await audit(db, { organizationId: user.organizationId, actorId: user.id, actorName: user.name, action: "Senha redefinida; todas as sessões encerradas", ip: meta.ip });
}
