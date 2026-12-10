// @vitest-environment node
import { Hono } from "hono";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ROLES, permissionsFor, roleHas } from "../auth/permissions";
import { handleApiRequest } from "../index";
import { logger } from "../lib/logger";
import { errorHandler } from "../middlewares/errorHandler";
import type { AppEnv } from "../types";
import { setup, type TestCtx } from "./helpers";

describe("Cabeçalhos e respostas", () => {
  let t: TestCtx;
  let token: string;
  beforeAll(async () => {
    t = await setup();
    token = (await t.login("medica@alfa.test")).token;
  });

  it("toda resposta da API tem headers de segurança e Cache-Control: no-store", async () => {
    for (const res of [await t.call("GET", "/central", { token }), await t.call("GET", "/central")]) {
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    }
  });

  it("não envia cabeçalhos CORS (outros sites não leem a API)", async () => {
    const res = await t.call("GET", "/central", { token, origin: "https://site-malicioso.example" });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("rota inexistente => 404 JSON; /health público", async () => {
    expect((await t.call("GET", "/nao-existe")).status).toBe(404);
    expect((await t.call("GET", "/health")).status).toBe(200);
  });

  it("corpo acima do limite => 413", async () => {
    const res = await t.call("POST", "/auth/login", { rawBody: JSON.stringify({ email: "a@b.c", password: "x".repeat(200_000) }) });
    expect(res.status).toBe(413);
  });

  it("ponte do servidor corta corpos gigantes em streaming (413) sem chegar à API", async () => {
    const big = new Request("http://localhost/api/auth/login", { method: "POST", body: "x".repeat(150_000), headers: { "content-type": "application/json" } });
    expect((await handleApiRequest(big)).status).toBe(413);
  });

  it("JSON inválido => 400 com mensagem genérica", async () => {
    const res = await t.call("POST", "/auth/login", { rawBody: "{nao-e-json" });
    expect(res.status).toBe(400);
  });

  it("prototype pollution: __proto__ / constructor no body são recusados e não contaminam objetos", async () => {
    const res = await t.call("PATCH", "/users/me", { token, rawBody: '{"name":"Médica","__proto__":{"isAdmin":true}}' });
    expect(res.status).toBe(400);
    const res2 = await t.call("PATCH", "/users/me", { token, rawBody: '{"name":"Médica","constructor":{"prototype":{"isAdmin":true}}}' });
    expect(res2.status).toBe(400);
    expect(({} as Record<string, unknown>)["isAdmin"]).toBeUndefined();
  });

  it("erros de validação dizem ONDE está o problema sem ecoar valores enviados", async () => {
    const res = await t.call("POST", "/auth/login", { body: { email: "isto-nao-e-email<script>", password: "x" } });
    expect(res.status).toBe(400);
    expect(res.text).not.toContain("<script>");
  });
});

describe("errorHandler", () => {
  it("erro inesperado => 500 genérico, sem stack trace nem mensagem interna", async () => {
    const app = new Hono<AppEnv>();
    app.get("/boom", () => { throw new Error("relation \"users\" does not exist at /srv/app/db.ts:42"); });
    app.onError(errorHandler);
    const res = await app.request("/boom");
    const body = await res.text();
    expect(res.status).toBe(500);
    expect(body).not.toMatch(/relation|users|db\.ts|at \//);
    expect(JSON.parse(body).error.code).toBe("INTERNAL_ERROR");
  });
});

describe("Logs", () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it("redige senhas, tokens, cookies e Authorization", () => {
    vi.stubEnv("DEBUG_LOGS", "1");
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    logger.info("teste", { body: { email: "a@b.c", password: "segredo123" }, headers: { authorization: "Bearer abc.def.ghi", cookie: "ct_rt=xyz" }, refreshToken: "rt-123", accessToken: "at-456" });
    const line = spy.mock.calls[0][0] as string;
    for (const secret of ["segredo123", "abc.def.ghi", "ct_rt=xyz", "rt-123", "at-456"]) expect(line).not.toContain(secret);
    expect(line).toContain("a@b.c");
    expect(line).toContain("[REDACTED]");
  });
});

describe("Mapa de permissões", () => {
  it("deny by default: permissão inexistente é negada para todos", () => {
    for (const role of ROLES) expect(roleHas(role, "qualquer:coisa" as never)).toBe(false);
  });

  it("perfil inexistente não tem permissão alguma", () => {
    expect(permissionsFor("ROOT" as never).size).toBe(0);
  });

  it("least privilege: só médicos laudam; só ADMIN gerencia usuários", () => {
    expect(ROLES.filter((r) => roleHas(r, "reports:write"))).toEqual(["DOCTOR"]);
    expect(ROLES.filter((r) => roleHas(r, "users:manage"))).toEqual(["ADMIN"]);
    expect(ROLES.filter((r) => roleHas(r, "settings:write"))).toEqual(["ADMIN"]);
  });
});
