import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import type { Env } from "../config/env";
import type { Db } from "../db/client";
import { refreshTokens, sessions, users } from "../db/schema";
import { audit } from "../lib/audit";
import { generateOpaqueToken, sha256 } from "../lib/crypto";
import { AppError, Unauthorized } from "../lib/errors";
import { logger } from "../lib/logger";

/**
 * REFRESH TOKEN — token OPACO (não é JWT), longa duração, em cookie HttpOnly.
 *
 * Por que opaco e não JWT? Porque ele SEMPRE é validado contra o banco (é
 * stateful). Um JWT aqui só adicionaria superfície sem benefício.
 *
 * Rotação: cada uso troca o token por um novo e marca o antigo como usado.
 * Se um token JÁ USADO reaparecer, alguém tem uma cópia dele (roubo): revogamos
 * a sessão inteira (a "família"), derrubando atacante e vítima. A vítima faz
 * login de novo; o atacante perde o acesso.
 */

export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
}

/** Janela em que reapresentar o token anterior é tratado como corrida legítima (duas abas), não roubo. */
const RACE_GRACE_MS = 10_000;

const plusSeconds = (s: number) => new Date(Date.now() + s * 1000);

async function issueRefreshToken(db: Db, env: Env, sessionId: string, sessionExpiresAt: Date) {
  const token = generateOpaqueToken();
  const slidingExpiry = plusSeconds(env.REFRESH_TOKEN_TTL_SECONDS);
  await db.insert(refreshTokens).values({
    sessionId,
    tokenHash: sha256(token), // o valor puro só existe no cookie do navegador
    // Expiração deslizante, mas nunca além do teto absoluto da sessão.
    expiresAt: slidingExpiry < sessionExpiresAt ? slidingExpiry : sessionExpiresAt,
  });
  return token;
}

export async function createSession(db: Db, env: Env, userId: string, meta: ClientMeta) {
  const expiresAt = plusSeconds(env.SESSION_ABSOLUTE_TTL_SECONDS);
  const [session] = await db
    .insert(sessions)
    .values({ userId, expiresAt, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 300) ?? null })
    .returning({ id: sessions.id });
  const refreshToken = await issueRefreshToken(db, env, session.id, expiresAt);
  return { sessionId: session.id, refreshToken };
}

/**
 * Troca um refresh token por um novo (rotação ATÔMICA).
 *
 * O coração é um UPDATE condicional:
 *   UPDATE refresh_tokens SET used_at = now()
 *   WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
 *   RETURNING session_id
 * O banco trava a linha durante o UPDATE: se duas requisições chegarem juntas
 * com o mesmo token, só UMA consegue marcá-lo como usado. A outra recebe 0
 * linhas. Isso elimina a condição de corrida "ler, checar e depois gravar" (TOCTOU),
 * que permitiria gerar dois tokens válidos a partir de um.
 */
export async function rotateRefreshToken(db: Db, env: Env, presented: string, meta: ClientMeta) {
  const tokenHash = sha256(presented);

  const consumed = await db
    .update(refreshTokens)
    .set({ usedAt: sql`now()` })
    .where(and(eq(refreshTokens.tokenHash, tokenHash), isNull(refreshTokens.usedAt), gt(refreshTokens.expiresAt, sql`now()`)))
    .returning({ sessionId: refreshTokens.sessionId });

  if (consumed.length === 0) {
    await handleUnusableToken(db, tokenHash, meta);
    throw Unauthorized("REFRESH_INVALID", "Sessão inválida. Faça login novamente.");
  }

  const sessionId = consumed[0].sessionId;
  const row = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, sessionId))
    .limit(1);
  const found = row[0];

  // Token válido não basta: a sessão e o usuário também precisam estar ativos.
  if (!found || found.session.revokedAt || found.session.expiresAt <= new Date() || found.user.status !== "active") {
    throw Unauthorized("SESSION_REVOKED", "Sessão encerrada. Faça login novamente.");
  }

  const refreshToken = await issueRefreshToken(db, env, sessionId, found.session.expiresAt);
  await db.update(sessions).set({ lastUsedAt: sql`now()`, ip: meta.ip }).where(eq(sessions.id, sessionId));
  return { user: found.user, sessionId, refreshToken };
}

/** O token não pôde ser consumido: descobrir se é inexistente/expirado, corrida ou REUSO. */
async function handleUnusableToken(db: Db, tokenHash: string, meta: ClientMeta) {
  const [old] = await db.select().from(refreshTokens).where(eq(refreshTokens.tokenHash, tokenHash)).limit(1);
  if (!old?.usedAt) return; // inexistente ou expirado: só 401

  if (Date.now() - old.usedAt.getTime() < RACE_GRACE_MS) {
    // Duas abas renovaram ao mesmo tempo. A outra já recebeu o cookie novo;
    // o cliente deve tentar de novo uma vez. Não revogamos para não deslogar à toa.
    throw new AppError(409, "REFRESH_RACE", "Renovação concorrente. Tente novamente.");
  }

  // REUSO de token antigo => provável roubo. Revoga a família inteira.
  const [session] = await db
    .update(sessions)
    .set({ revokedAt: sql`now()`, revokedReason: "refresh_token_reuse" })
    .where(and(eq(sessions.id, old.sessionId), isNull(sessions.revokedAt)))
    .returning({ userId: sessions.userId });
  logger.warn("refresh_token_reuse_detected", { sessionId: old.sessionId, ip: meta.ip });
  if (session) {
    await audit(db, { actorId: session.userId, actorName: "sistema", action: "Reuso de refresh token detectado: sessão revogada", targetType: "session", targetId: old.sessionId, ip: meta.ip });
  }
}

export async function revokeSession(db: Db, sessionId: string, reason: string) {
  await db.update(sessions).set({ revokedAt: sql`now()`, revokedReason: reason }).where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}

/** Logout em todos os dispositivos (opcionalmente preservando a sessão atual). */
export async function revokeAllUserSessions(db: Db, userId: string, reason: string, exceptSessionId?: string) {
  const conditions = [eq(sessions.userId, userId), isNull(sessions.revokedAt)];
  if (exceptSessionId) conditions.push(ne(sessions.id, exceptSessionId));
  await db.update(sessions).set({ revokedAt: sql`now()`, revokedReason: reason }).where(and(...conditions));
}

export async function sessionIdFromRefreshToken(db: Db, presented: string): Promise<string | null> {
  const [row] = await db.select({ sessionId: refreshTokens.sessionId }).from(refreshTokens).where(eq(refreshTokens.tokenHash, sha256(presented))).limit(1);
  return row?.sessionId ?? null;
}
