import { eq, sql } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import * as authService from "../../auth/auth.service";
import { revokeAllUserSessions, revokeSession, sessionIdFromRefreshToken } from "../../auth/session.service";
import { users } from "../../db/schema";
import { audit } from "../../lib/audit";
import { AppError, Unauthorized } from "../../lib/errors";
import { authenticate } from "../../middlewares/authenticate";
import { rateLimit, type RateLimitStore } from "../../middlewares/rateLimit";
import { requireSameOrigin } from "../../middlewares/requestContext";
import { valid, validateRequest } from "../../middlewares/validateRequest";
import type { AppEnv } from "../../types";

/**
 * Cookie do refresh token:
 * - HttpOnly: JavaScript (inclusive um script injetado por XSS) não consegue LER o token.
 * - Secure: só trafega em HTTPS (localhost é exceção aceita pelos navegadores).
 * - SameSite=Strict: não é enviado em requisições iniciadas por outros sites (CSRF).
 * - Path=/api/auth: só vai para as rotas de autenticação, não para toda a API.
 */
export const REFRESH_COOKIE = "ct_rt";

// Política de senha (NIST 800-63B): comprimento importa mais que regras de "símbolo obrigatório".
export const PasswordSchema = z.string().min(12, "A senha precisa de pelo menos 12 caracteres.").max(128);
const EmailSchema = z.string().trim().toLowerCase().email().max(254);

const LoginBody = z.object({ email: EmailSchema, password: z.string().min(1).max(128) }).strict();
const ChangePasswordBody = z.object({ currentPassword: z.string().min(1).max(128), newPassword: PasswordSchema }).strict();
const ForgotBody = z.object({ email: EmailSchema }).strict();
const ResetBody = z.object({ token: z.string().min(20).max(200), newPassword: PasswordSchema }).strict();

const meta = (c: Context<AppEnv>) => ({ ip: c.get("ip"), userAgent: c.req.header("user-agent") ?? null });

function setRefreshCookie(c: Context<AppEnv>, token: string) {
  const { env } = c.get("deps");
  setCookie(c, REFRESH_COOKIE, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: "Strict",
    path: "/api/auth",
    maxAge: env.REFRESH_TOKEN_TTL_SECONDS,
  });
}
const clearRefreshCookie = (c: Context<AppEnv>) => deleteCookie(c, REFRESH_COOKIE, { path: "/api/auth", secure: c.get("deps").env.COOKIE_SECURE });

export function authRoutes(limits: RateLimitStore) {
  const r = new Hono<AppEnv>();
  const fifteenMin = 15 * 60_000;

  r.post(
    "/login",
    validateRequest({ json: LoginBody }),
    // Dois limites: por IP (um atacante testando muitas contas) e por e-mail
    // (muitos IPs atacando uma conta). O limite por e-mail vale até para e-mails
    // inexistentes, então o 429 não revela quais contas existem.
    rateLimit({ name: "login-ip", windowMs: fifteenMin, max: 30, key: (c) => c.get("ip"), store: limits }),
    rateLimit({ name: "login-email", windowMs: fifteenMin, max: 5, key: (c) => valid(c, "json", LoginBody).email, store: limits }),
    async (c) => {
      const { email, password } = valid(c, "json", LoginBody);
      const { refreshToken, ...result } = await authService.login(c.get("deps"), email, password, meta(c));
      setRefreshCookie(c, refreshToken);
      return c.json(result);
    },
  );

  // Renova a sessão. Usa o cookie, então exige mesma origem (CSRF).
  r.post(
    "/refresh",
    requireSameOrigin,
    rateLimit({ name: "refresh-ip", windowMs: 60_000, max: 60, key: (c) => c.get("ip"), store: limits }),
    async (c) => {
      const presented = getCookie(c, REFRESH_COOKIE);
      if (!presented) throw Unauthorized("REFRESH_MISSING", "Sessão não encontrada.");
      try {
        const { refreshToken, ...result } = await authService.refresh(c.get("deps"), presented, meta(c));
        setRefreshCookie(c, refreshToken);
        return c.json(result);
      } catch (error) {
        // Em corrida (409) o cookie novo já está no navegador: não apagar.
        if (error instanceof AppError && error.status === 401) clearRefreshCookie(c);
        throw error;
      }
    },
  );

  // Logout neste dispositivo: revoga a sessão no banco e apaga o cookie.
  r.post("/logout", requireSameOrigin, async (c) => {
    const presented = getCookie(c, REFRESH_COOKIE);
    if (presented) {
      const sessionId = await sessionIdFromRefreshToken(c.get("deps").db, presented);
      if (sessionId) await revokeSession(c.get("deps").db, sessionId, "logout");
    }
    clearRefreshCookie(c);
    return c.body(null, 204);
  });

  // Logout em TODOS os dispositivos: revoga as sessões e incrementa authzVersion,
  // o que invalida na hora até os access tokens ainda não expirados.
  r.post("/logout-all", authenticate, async (c) => {
    const { db } = c.get("deps");
    const auth = c.get("auth");
    await revokeAllUserSessions(db, auth.id, "logout_all");
    await db.update(users).set({ authzVersion: sql`${users.authzVersion} + 1` }).where(eq(users.id, auth.id));
    await audit(db, { organizationId: auth.organizationId, actorId: auth.id, actorName: auth.name, action: "Logout em todos os dispositivos", ip: c.get("ip") });
    clearRefreshCookie(c);
    return c.body(null, 204);
  });

  r.get("/me", authenticate, async (c) => {
    const [user] = await c.get("deps").db.select().from(users).where(eq(users.id, c.get("auth").id)).limit(1);
    return c.json({ user: authService.toPublicUser(user) });
  });

  r.post("/password/change", authenticate, validateRequest({ json: ChangePasswordBody }), async (c) => {
    const { currentPassword, newPassword } = valid(c, "json", ChangePasswordBody);
    const auth = c.get("auth");
    return c.json(await authService.changePassword(c.get("deps"), auth.id, auth.sessionId, currentPassword, newPassword, meta(c)));
  });

  r.post(
    "/password/forgot",
    validateRequest({ json: ForgotBody }),
    rateLimit({ name: "forgot-ip", windowMs: fifteenMin, max: 10, key: (c) => c.get("ip"), store: limits }),
    async (c) => {
      await authService.requestPasswordReset(c.get("deps"), valid(c, "json", ForgotBody).email, meta(c));
      // 202 e a MESMA mensagem para qualquer e-mail: não revela se a conta existe.
      return c.json({ message: "Se o e-mail estiver cadastrado, você receberá as instruções em instantes." }, 202);
    },
  );

  r.post(
    "/password/reset",
    validateRequest({ json: ResetBody }),
    rateLimit({ name: "reset-ip", windowMs: fifteenMin, max: 10, key: (c) => c.get("ip"), store: limits }),
    async (c) => {
      const { token, newPassword } = valid(c, "json", ResetBody);
      await authService.resetPassword(c.get("deps"), token, newPassword, meta(c));
      return c.body(null, 204);
    },
  );

  return r;
}
