import { SignJWT } from "jose";
import { createApp } from "../app";
import { loadEnv } from "../config/env";
import { createDb, type Db } from "../db/client";
import { seedOrganization } from "../db/seed";
import { MemoryMailer } from "../lib/mailer";
import type { RateLimitStore } from "../middlewares/rateLimit";

/**
 * Infraestrutura dos testes de segurança.
 * Cada suíte ganha um banco PGlite EM MEMÓRIA, novo e isolado: nada toca o
 * banco local de desenvolvimento, e nenhum teste depende da ordem de outro.
 */
export const PASSWORD = "senha-de-teste-123456"; // só existe neste banco em memória
export const ORIGIN = "http://localhost:8090";
export const SECRET = "segredo-de-teste-com-mais-de-32-caracteres!!";

/** Rate limit desligado: os testes fazem muitos logins. Há testes específicos com o limite ligado. */
export const noRateLimit: RateLimitStore = { hit: () => ({ count: 0, resetAt: Date.now() }), reset: () => {} };

export async function setup(opts: { rateLimitStore?: RateLimitStore; env?: Record<string, string> } = {}) {
  const db = await createDb();
  const env = loadEnv({ NODE_ENV: "test", JWT_ACCESS_SECRET: SECRET, APP_ORIGIN: ORIGIN, PGLITE_DATA_DIR: "", ...opts.env });
  const mailer = new MemoryMailer();

  const alfa = await seedOrganization(db, {
    name: "Alfa",
    password: PASSWORD,
    exams: 6,
    users: [
      { email: "medica@alfa.test", name: "Médica Alfa", role: "DOCTOR" },
      { email: "medico@alfa.test", name: "Médico Alfa", role: "DOCTOR" },
      { email: "gestora@alfa.test", name: "Gestora Alfa", role: "MANAGER" },
      { email: "admin@alfa.test", name: "Admin Alfa", role: "ADMIN" },
      { email: "inativo@alfa.test", name: "Inativo Alfa", role: "DOCTOR", status: "disabled" },
    ],
  });
  const beta = await seedOrganization(db, {
    name: "Beta",
    password: PASSWORD,
    exams: 2,
    users: [
      { email: "medica@beta.test", name: "Médica Beta", role: "DOCTOR" },
      { email: "admin@beta.test", name: "Admin Beta", role: "ADMIN" },
    ],
  });

  const app = createApp({ db, env, mailer }, { rateLimitStore: opts.rateLimitStore ?? noRateLimit });
  return { app, db, env, mailer, alfa, beta, ...client(app) };
}

type App = ReturnType<typeof createApp>;

export interface CallOptions {
  token?: string;
  body?: unknown;
  rawBody?: string;
  cookie?: string;
  origin?: string | null;
  headers?: Record<string, string>;
}

export function client(app: App) {
  async function call(method: string, path: string, o: CallOptions = {}) {
    const headers: Record<string, string> = { ...o.headers };
    if (o.token) headers["authorization"] = `Bearer ${o.token}`;
    if (o.cookie) headers["cookie"] = o.cookie;
    if (o.origin !== null) headers["origin"] = o.origin ?? ORIGIN;
    let body: string | undefined;
    if (o.rawBody !== undefined || o.body !== undefined) {
      headers["content-type"] = "application/json";
      body = o.rawBody ?? JSON.stringify(o.body);
    }
    const res = await app.request(`/api${path}`, { method, headers, body });
    const text = await res.text();
    let json: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
    try { json = text ? JSON.parse(text) : null; } catch { /* corpo não-JSON */ }
    return { status: res.status, json, text, headers: res.headers };
  }

  /** Faz login e devolve o access token e o cookie de refresh ("ct_rt=..."). */
  async function login(email: string, password = PASSWORD) {
    const res = await call("POST", "/auth/login", { body: { email, password } });
    if (res.status !== 200) throw new Error(`login ${email} falhou: ${res.status} ${res.text}`);
    return { token: res.json.accessToken as string, cookie: refreshCookie(res.headers)!, user: res.json.user, res };
  }

  return { call, login };
}

export function refreshCookie(headers: Headers): string | null {
  const raw = headers.get("set-cookie") ?? "";
  const match = /ct_rt=([^;]*)/.exec(raw);
  return match && match[1] ? `ct_rt=${match[1]}` : null;
}

/** Cria JWTs arbitrários para simular ataques (segredo errado, expirado, etc.). */
export async function forgeToken(claims: Record<string, unknown>, opts: { secret?: string; alg?: string; iss?: string; aud?: string; exp?: number; nbf?: number } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: opts.alg ?? "HS256", typ: "JWT" })
    .setSubject(String(claims["sub"]))
    .setIssuer(opts.iss ?? "cardiotriagem-api")
    .setAudience(opts.aud ?? "cardiotriagem-web")
    .setIssuedAt(now - 5)
    .setNotBefore(opts.nbf ?? now - 5)
    .setJti(crypto.randomUUID())
    .setExpirationTime(opts.exp ?? now + 600)
    .sign(new TextEncoder().encode(opts.secret ?? SECRET));
}

/** Decodifica (SEM verificar) só para montar tokens adulterados nos testes. */
export function decodePayload(token: string) {
  return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
}

export type TestCtx = Awaited<ReturnType<typeof setup>>;
export type { Db };
