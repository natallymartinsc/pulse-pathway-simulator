// @vitest-environment node
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { refreshTokens, sessions, users } from "../db/schema";
import { sha256 } from "../lib/crypto";
import { decodePayload, PASSWORD, refreshCookie, setup, type TestCtx } from "./helpers";

describe("Refresh token: rotação e detecção de reuso", () => {
  let t: TestCtx;
  beforeEach(async () => { t = await setup(); });

  const refresh = (cookie: string, origin?: string | null) => t.call("POST", "/auth/refresh", { cookie, origin });

  it("troca o refresh token por um novo e emite novo access token", async () => {
    const { cookie } = await t.login("medica@alfa.test");
    const res = await refresh(cookie);
    expect(res.status).toBe(200);
    expect(res.json.accessToken).toMatch(/^ey/);
    const next = refreshCookie(res.headers)!;
    expect(next).toBeTruthy();
    expect(next).not.toBe(cookie);
  });

  it("o novo refresh token funciona e a cadeia continua", async () => {
    const { cookie } = await t.login("medica@alfa.test");
    const c2 = refreshCookie((await refresh(cookie)).headers)!;
    const c3 = refreshCookie((await refresh(c2)).headers)!;
    expect((await refresh(c3)).status).toBe(200);
  });

  it("reuso de token antigo (fora da janela de corrida) revoga a SESSÃO INTEIRA", async () => {
    const { cookie, token } = await t.login("medica@alfa.test");
    const c2 = refreshCookie((await refresh(cookie)).headers)!;
    // Simula que o token antigo foi usado há 1 minuto (fora dos 10 s de tolerância).
    await t.db.update(refreshTokens).set({ usedAt: sql`now() - interval '1 minute'` }).where(eq(refreshTokens.tokenHash, sha256(cookie.split("=")[1])));

    const reuse = await refresh(cookie); // atacante com cópia antiga
    expect(reuse.status).toBe(401);

    // A vítima (com o token atual) também perde a sessão: a família foi revogada.
    expect((await refresh(c2)).status).toBe(401);
    expect((await t.call("GET", "/central", { token })).status).toBe(401);
    const [s] = await t.db.select().from(sessions).where(eq(sessions.id, decodePayload(token).sid));
    expect(s.revokedReason).toBe("refresh_token_reuse");
  });

  it("duas renovações SIMULTÂNEAS com o mesmo token: só uma vence (sem duplicar tokens)", async () => {
    const { cookie } = await t.login("medica@alfa.test");
    const results = await Promise.all([refresh(cookie), refresh(cookie), refresh(cookie)]);
    const ok = results.filter((r) => r.status === 200);
    expect(ok).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(2); // corrida legítima, sessão preservada
    expect((await refresh(refreshCookie(ok[0].headers)!)).status).toBe(200);
  });

  it("401 com refresh token inexistente/forjado", async () => {
    expect((await refresh("ct_rt=inventado-pelo-atacante")).status).toBe(401);
  });

  it("401 sem cookie", async () => {
    expect((await t.call("POST", "/auth/refresh")).status).toBe(401);
  });

  it("401 com refresh token expirado", async () => {
    const { cookie } = await t.login("medica@alfa.test");
    await t.db.update(refreshTokens).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await refresh(cookie)).status).toBe(401);
  });

  it("respeita o teto ABSOLUTO da sessão, mesmo com refresh token válido", async () => {
    const { cookie } = await t.login("medica@alfa.test");
    await t.db.update(sessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await refresh(cookie)).status).toBe(401);
  });

  it("CSRF: recusa refresh sem Origin", async () => {
    const { cookie } = await t.login("medica@alfa.test");
    const res = await refresh(cookie, null);
    expect(res.status).toBe(403);
    expect(res.json.error.code).toBe("CSRF_REJECTED");
  });

  it("CSRF: recusa refresh vindo de outra origem", async () => {
    const { cookie } = await t.login("medica@alfa.test");
    expect((await refresh(cookie, "https://site-malicioso.example")).status).toBe(403);
    expect((await t.call("POST", "/auth/logout", { cookie, origin: "https://site-malicioso.example" })).status).toBe(403);
  });
});

describe("Ciclo de vida da sessão", () => {
  let t: TestCtx;
  beforeEach(async () => { t = await setup(); });

  it("logout revoga a sessão: refresh e access token param de funcionar", async () => {
    const { cookie, token } = await t.login("medica@alfa.test");
    const res = await t.call("POST", "/auth/logout", { cookie });
    expect(res.status).toBe(204);
    expect(res.headers.get("set-cookie")).toMatch(/ct_rt=;|Max-Age=0/);
    expect((await t.call("POST", "/auth/refresh", { cookie })).status).toBe(401);
    expect((await t.call("GET", "/central", { token })).status).toBe(401);
  });

  it("logout em um dispositivo não derruba os outros", async () => {
    const a = await t.login("medica@alfa.test");
    const b = await t.login("medica@alfa.test");
    await t.call("POST", "/auth/logout", { cookie: a.cookie });
    expect((await t.call("GET", "/central", { token: b.token })).status).toBe(200);
  });

  it("logout em TODOS os dispositivos invalida todas as sessões e access tokens", async () => {
    const a = await t.login("medica@alfa.test");
    const b = await t.login("medica@alfa.test");
    expect((await t.call("POST", "/auth/logout-all", { token: a.token })).status).toBe(204);
    for (const s of [a, b]) {
      expect((await t.call("GET", "/central", { token: s.token })).status).toBe(401);
      expect((await t.call("POST", "/auth/refresh", { cookie: s.cookie })).status).toBe(401);
    }
  });

  it("usuário DESATIVADO perde o acesso imediatamente (access e refresh)", async () => {
    const doctor = await t.login("medico@alfa.test");
    const admin = await t.login("admin@alfa.test");
    expect((await t.call("PATCH", `/admin/users/${doctor.user.id}`, { token: admin.token, body: { status: "disabled" } })).status).toBe(200);
    expect((await t.call("GET", "/central", { token: doctor.token })).status).toBe(401);
    expect((await t.call("POST", "/auth/refresh", { cookie: doctor.cookie })).status).toBe(401);
    expect((await t.call("POST", "/auth/login", { body: { email: "medico@alfa.test", password: PASSWORD } })).status).toBe(401);
  });

  it("mudança de PAPEL invalida tokens antigos (permissão desatualizada não sobrevive)", async () => {
    const doctor = await t.login("medico@alfa.test");
    const admin = await t.login("admin@alfa.test");
    await t.call("PATCH", `/admin/users/${doctor.user.id}`, { token: admin.token, body: { role: "MANAGER" } });
    const res = await t.call("GET", "/central", { token: doctor.token });
    expect(res.status).toBe(401);
    expect(res.json.error.code).toBe("AUTHZ_STALE");
    // Após renovar, o novo token reflete o papel novo.
    const renewed = await t.call("POST", "/auth/refresh", { cookie: doctor.cookie });
    expect(renewed.status).toBe(200);
    expect(renewed.json.user.role).toBe("MANAGER");
    expect((await t.call("GET", "/metrics", { token: renewed.json.accessToken })).status).toBe(200);
  });

  it("/auth/me reflete o usuário atual sem dados sensíveis", async () => {
    const { token } = await t.login("gestora@alfa.test");
    const res = await t.call("GET", "/auth/me", { token });
    expect(res.json.user).toMatchObject({ email: "gestora@alfa.test", role: "MANAGER" });
    expect(res.json.user.permissions).toContain("metrics:read");
    expect(JSON.stringify(res.json)).not.toMatch(/hash/i);
  });
});

describe("Senhas", () => {
  let t: TestCtx;
  beforeEach(async () => { t = await setup(); });

  it("o banco guarda Argon2id, nunca a senha", async () => {
    const [u] = await t.db.select().from(users).where(eq(users.email, "medica@alfa.test"));
    expect(u.passwordHash).toMatch(/^\$argon2id\$/);
    expect(u.passwordHash).not.toContain(PASSWORD);
  });

  it("troca de senha exige a senha atual", async () => {
    const { token } = await t.login("medica@alfa.test");
    const res = await t.call("POST", "/auth/password/change", { token, body: { currentPassword: "errada-errada-123", newPassword: "nova-senha-bem-longa-1" } });
    expect(res.status).toBe(400);
  });

  it("troca de senha recusa senha fraca (curta)", async () => {
    const { token } = await t.login("medica@alfa.test");
    expect((await t.call("POST", "/auth/password/change", { token, body: { currentPassword: PASSWORD, newPassword: "curta" } })).status).toBe(400);
  });

  it("troca de senha encerra as OUTRAS sessões e mantém a atual com token novo", async () => {
    const current = await t.login("medica@alfa.test");
    const other = await t.login("medica@alfa.test");
    const res = await t.call("POST", "/auth/password/change", { token: current.token, body: { currentPassword: PASSWORD, newPassword: "nova-senha-bem-longa-1" } });
    expect(res.status).toBe(200);
    expect((await t.call("GET", "/central", { token: res.json.accessToken })).status).toBe(200);
    expect((await t.call("GET", "/central", { token: other.token })).status).toBe(401);
    expect((await t.call("POST", "/auth/refresh", { cookie: other.cookie })).status).toBe(401);
    expect((await t.call("POST", "/auth/login", { body: { email: "medica@alfa.test", password: PASSWORD } })).status).toBe(401);
    await expect(t.login("medica@alfa.test", "nova-senha-bem-longa-1")).resolves.toBeTruthy();
  });

  it("esqueci a senha: resposta idêntica para e-mail existente e inexistente; e-mail só para o existente", async () => {
    const a = await t.call("POST", "/auth/password/forgot", { body: { email: "medica@alfa.test" } });
    const b = await t.call("POST", "/auth/password/forgot", { body: { email: "ninguem@alfa.test" } });
    expect(a.status).toBe(202);
    expect(b.status).toBe(202);
    expect(a.json).toEqual(b.json);
    expect(t.mailer.sent).toHaveLength(1);
    expect(t.mailer.sent[0].to).toBe("medica@alfa.test");
  });

  it("o link de redefinição leva o token no fragmento (#), e o banco só guarda o hash", async () => {
    await t.call("POST", "/auth/password/forgot", { body: { email: "medica@alfa.test" } });
    const token = /#token=([\w-]+)/.exec(t.mailer.sent[0].text)![1];
    const rows = JSON.stringify(await t.db.query.passwordResetTokens.findMany());
    expect(rows).not.toContain(token);
    expect(rows).toContain(sha256(token));
  });

  it("redefinição: token de uso único, revoga todas as sessões e troca a senha", async () => {
    const session = await t.login("medica@alfa.test");
    await t.call("POST", "/auth/password/forgot", { body: { email: "medica@alfa.test" } });
    const token = /#token=([\w-]+)/.exec(t.mailer.sent[0].text)![1];

    expect((await t.call("POST", "/auth/password/reset", { body: { token, newPassword: "senha-redefinida-123" } })).status).toBe(204);
    expect((await t.call("POST", "/auth/password/reset", { body: { token, newPassword: "outra-senha-qualquer-1" } })).status).toBe(400); // reuso
    expect((await t.call("GET", "/central", { token: session.token })).status).toBe(401);
    await expect(t.login("medica@alfa.test", "senha-redefinida-123")).resolves.toBeTruthy();
  });

  it("redefinição recusa token expirado ou inventado", async () => {
    await t.call("POST", "/auth/password/forgot", { body: { email: "medica@alfa.test" } });
    const token = /#token=([\w-]+)/.exec(t.mailer.sent[0].text)![1];
    await t.db.execute(sql`update password_reset_tokens set expires_at = now() - interval '1 second'`);
    expect((await t.call("POST", "/auth/password/reset", { body: { token, newPassword: "senha-redefinida-123" } })).status).toBe(400);
    expect((await t.call("POST", "/auth/password/reset", { body: { token: "x".repeat(43), newPassword: "senha-redefinida-123" } })).status).toBe(400);
  });
});
