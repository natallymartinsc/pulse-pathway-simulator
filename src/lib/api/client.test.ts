import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { safeRedirectTarget } from "@/lib/auth/guards";
import { clearSession, getAccessToken, getAuthState, setSession } from "@/lib/auth/session";
import { ApiError, apiFetch } from "./client";

const user = { id: "u1", name: "Médica", email: "m@x.test", role: "DOCTOR" as const, organizationId: "o1", permissions: ["exams:read"] };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("apiFetch: renovação single-flight", () => {
  let refreshCalls = 0;

  beforeEach(() => {
    refreshCalls = 0;
    setSession("token-velho", user);
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/auth/refresh")) {
        refreshCalls++;
        await new Promise((r) => setTimeout(r, 20));
        return json(200, { accessToken: "token-novo", user });
      }
      const auth = (init.headers as Record<string, string>)["Authorization"];
      return auth === "Bearer token-novo" ? json(200, { ok: true }) : json(401, { error: { code: "TOKEN_EXPIRED", message: "Sessão expirada." } });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); clearSession(); });

  it("5 requisições com token expirado disparam UM único refresh e todas são repetidas com sucesso", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => apiFetch<{ ok: boolean }>("/central")));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(refreshCalls).toBe(1);
    expect(getAccessToken()).toBe("token-novo");
  });

  it("access token vai só no header Authorization e nunca é persistido no storage", async () => {
    await apiFetch("/central");
    expect(JSON.stringify({ ...localStorage })).not.toContain("token");
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("token");
  });
});

describe("apiFetch: sessão perdida", () => {
  afterEach(() => { vi.unstubAllGlobals(); clearSession(); });

  it("se o refresh falha, limpa a sessão e propaga 401", async () => {
    setSession("token-velho", user);
    vi.stubGlobal("fetch", vi.fn(async () => json(401, { error: { code: "REFRESH_INVALID", message: "Sessão inválida." } })));
    await expect(apiFetch("/central")).rejects.toMatchObject({ status: 401 });
    expect(getAuthState().status).toBe("anonymous");
    expect(getAccessToken()).toBeNull();
  });

  it("403 NÃO tenta refresh (falta de permissão não se resolve renovando token)", async () => {
    setSession("token", user);
    const fetchMock = vi.fn(async () => json(403, { error: { code: "FORBIDDEN", message: "Sem permissão." } }));
    vi.stubGlobal("fetch", fetchMock);
    const error = (await apiFetch("/metrics").catch((e: unknown) => e)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("safeRedirectTarget (open redirect)", () => {
  it.each([
    ["/fila", "/fila"],
    ["/ecg/123?x=1", "/ecg/123?x=1"],
    ["https://site-falso.example", "/"],
    ["//site-falso.example", "/"],
    ["/\\site-falso.example", "/"],
    ["javascript:alert(1)", "/"],
    [undefined, "/"],
    ["/login", "/"],
    ["/login?redirect=%2Flogin%3Fredirect%3D%252Ffila", "/"],
    ["/login-ajuda", "/login-ajuda"],
  ])("%s => %s", (input, expected) => {
    expect(safeRedirectTarget(input)).toBe(expected);
  });
});
