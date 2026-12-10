// @vitest-environment node
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { sessions, users } from "../db/schema";
import { MemoryRateLimitStore } from "../middlewares/rateLimit";
import { decodePayload, forgeToken, PASSWORD, setup, type TestCtx } from "./helpers";

describe("Login", () => {
  let t: TestCtx;
  beforeAll(async () => { t = await setup(); });

  it("autentica com credenciais válidas e devolve só dados públicos do usuário", async () => {
    const { res, user } = await t.login("medica@alfa.test");
    expect(res.json.accessToken).toMatch(/^ey/);
    expect(res.json.refreshToken).toBeUndefined(); // refresh token NUNCA vai no corpo
    expect(user).toMatchObject({ email: "medica@alfa.test", role: "DOCTOR" });
    expect(JSON.stringify(user)).not.toMatch(/hash|password|failed/i);
  });

  it("grava o refresh token em cookie HttpOnly, Secure, SameSite=Strict e restrito a /api/auth", async () => {
    const { res } = await t.login("medica@alfa.test");
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/auth/);
  });

  it("não guarda o refresh token em texto puro no banco (só o hash)", async () => {
    const { cookie } = await t.login("medica@alfa.test");
    const raw = cookie.split("=")[1];
    const dump = JSON.stringify(await t.db.query.refreshTokens.findMany());
    expect(dump).not.toContain(raw);
  });

  it("senha errada e e-mail inexistente recebem resposta IDÊNTICA (sem enumeração)", async () => {
    const wrong = await t.call("POST", "/auth/login", { body: { email: "medica@alfa.test", password: "errada-errada-123" } });
    const missing = await t.call("POST", "/auth/login", { body: { email: "ninguem@alfa.test", password: "errada-errada-123" } });
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect({ ...wrong.json.error, requestId: 0 }).toEqual({ ...missing.json.error, requestId: 0 });
  });

  it("conta desativada não entra e recebe a mesma mensagem genérica", async () => {
    const res = await t.call("POST", "/auth/login", { body: { email: "inativo@alfa.test", password: PASSWORD } });
    expect(res.status).toBe(401);
    expect(res.json.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("recusa campos extras no login (mass assignment)", async () => {
    const res = await t.call("POST", "/auth/login", { body: { email: "medica@alfa.test", password: PASSWORD, role: "ADMIN" } });
    expect(res.status).toBe(400);
  });

  it("e-mail é case-insensitive", async () => {
    await expect(t.login("MEDICA@Alfa.Test")).resolves.toBeTruthy();
  });

  it("emite claims completos (iss, aud, exp, nbf, iat, jti, sub, sid) e nenhum dado sensível", async () => {
    const { token } = await t.login("medica@alfa.test");
    const p = decodePayload(token);
    for (const claim of ["iss", "aud", "exp", "nbf", "iat", "jti", "sub", "sid", "org", "ver"]) expect(p).toHaveProperty(claim);
    expect(p.exp - p.iat).toBe(600);
    expect(JSON.stringify(p)).not.toMatch(/email|password|hash/i);
  });
});

describe("Força bruta", () => {
  it("bloqueia a conta temporariamente após N senhas erradas, mesmo com a senha certa depois", async () => {
    const t = await setup({ env: { LOGIN_MAX_ATTEMPTS: "3" } });
    for (let i = 0; i < 3; i++) await t.call("POST", "/auth/login", { body: { email: "medico@alfa.test", password: "errada-errada-123" } });
    const res = await t.call("POST", "/auth/login", { body: { email: "medico@alfa.test", password: PASSWORD } });
    expect(res.status).toBe(429);
    const [u] = await t.db.select().from(users).where(eq(users.email, "medico@alfa.test"));
    expect(u.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it("limita tentativas por e-mail, inclusive de e-mails inexistentes (429 não revela contas)", async () => {
    const t = await setup({ rateLimitStore: new MemoryRateLimitStore() });
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      statuses.push((await t.call("POST", "/auth/login", { body: { email: "fantasma@alfa.test", password: "errada-errada-123" } })).status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses.slice(5)).toEqual([429, 429]);
  });

  it("devolve Retry-After no 429", async () => {
    const t = await setup({ rateLimitStore: new MemoryRateLimitStore() });
    let last;
    for (let i = 0; i < 6; i++) last = await t.call("POST", "/auth/login", { body: { email: "x@alfa.test", password: "errada-errada-123" } });
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("Validação do access token (JWT)", () => {
  let t: TestCtx;
  let valid: { token: string };
  let claims: Record<string, unknown>;
  beforeAll(async () => {
    t = await setup();
    valid = await t.login("medica@alfa.test");
    const p = decodePayload(valid.token);
    claims = { sub: p.sub, sid: p.sid, org: p.org, role: p.role, ver: p.ver };
  });

  const central = (token?: string) => t.call("GET", "/central", { token });

  it("aceita um token válido", async () => {
    expect((await central(valid.token)).status).toBe(200);
  });

  it("401 sem token", async () => {
    expect((await central()).status).toBe(401);
  });

  it("401 com esquema diferente de Bearer", async () => {
    const res = await t.call("GET", "/central", { headers: { authorization: `Basic ${valid.token}` } });
    expect(res.status).toBe(401);
  });

  it("401 com token malformado", async () => {
    expect((await central("nao.e.um.jwt")).status).toBe(401);
  });

  it("401 com alg: none (token sem assinatura)", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(JSON.stringify({ ...claims, iss: "cardiotriagem-api", aud: "cardiotriagem-web", exp: 9999999999 })).toString("base64url");
    expect((await central(`${header}.${body}.`)).status).toBe(401);
  });

  it("401 quando assinado com outro segredo", async () => {
    expect((await central(await forgeToken(claims, { secret: "outro-segredo-qualquer-com-32-caracteres!" }))).status).toBe(401);
  });

  it("401 quando o algoritmo não está na allowlist (HS512)", async () => {
    expect((await central(await forgeToken(claims, { alg: "HS512" }))).status).toBe(401);
  });

  it("401 quando o payload é adulterado (ex.: role trocado para ADMIN) mantendo a assinatura", async () => {
    const [h, , s] = valid.token.split(".");
    const tampered = Buffer.from(JSON.stringify({ ...decodePayload(valid.token), role: "ADMIN" })).toString("base64url");
    expect((await central(`${h}.${tampered}.${s}`)).status).toBe(401);
  });

  it("401 TOKEN_EXPIRED com token expirado", async () => {
    const now = Math.floor(Date.now() / 1000);
    const res = await central(await forgeToken(claims, { exp: now - 60 }));
    expect(res.status).toBe(401);
    expect(res.json.error.code).toBe("TOKEN_EXPIRED");
  });

  it("401 com issuer errado", async () => {
    expect((await central(await forgeToken(claims, { iss: "outro-emissor" }))).status).toBe(401);
  });

  it("401 com audience errada", async () => {
    expect((await central(await forgeToken(claims, { aud: "outra-aplicacao" }))).status).toBe(401);
  });

  it("401 com nbf no futuro (token ainda não válido)", async () => {
    const now = Math.floor(Date.now() / 1000);
    expect((await central(await forgeToken(claims, { nbf: now + 3600 }))).status).toBe(401);
  });

  it("401 com token bem assinado mas sessão inexistente", async () => {
    expect((await central(await forgeToken({ ...claims, sid: crypto.randomUUID() }))).status).toBe(401);
  });

  it("401 com token bem assinado mas usuário de outra sessão (sid de outro usuário)", async () => {
    const other = await t.login("medico@alfa.test");
    const otherSid = decodePayload(other.token).sid;
    expect((await central(await forgeToken({ ...claims, sid: otherSid }))).status).toBe(401);
  });

  it("401 quando a sessão do token foi revogada", async () => {
    const s = await t.login("medica@alfa.test");
    await t.db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, decodePayload(s.token).sid));
    expect((await central(s.token)).status).toBe(401);
  });
});
