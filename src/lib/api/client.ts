import { clearSession, getAccessToken, setSession } from "@/lib/auth/session";
import type { ApiErrorBody, PublicUser } from "@shared/api/types";

export const API_BASE = `${import.meta.env.BASE_URL.replace(/\/$/, "")}/api`;

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message);
    this.name = "ApiError";
  }
}

const COMMON_HEADERS = { "X-Requested-With": "fetch" };

async function toApiError(res: Response): Promise<ApiError> {
  const body = (await res.json().catch(() => null)) as ApiErrorBody | null;
  return new ApiError(res.status, body?.error.code ?? "HTTP_ERROR", body?.error.message ?? `Erro ${res.status}`, body?.error.details);
}

// ---------- Renovação "single-flight" ----------
//
// Problema: o access token expira e a tela dispara 5 requisições ao mesmo tempo.
// Todas recebem 401. Se cada uma chamasse /refresh, só a primeira teria sucesso
// (rotação!) e as outras apresentariam um token JÁ USADO, que o backend trata
// como roubo e revoga a sessão.
//
// Solução em duas camadas:
// 1. Na aba: uma única promise de refresh compartilhada (as demais esperam por ela).
// 2. Entre abas: navigator.locks serializa o refresh. A segunda aba, ao entrar
//    no lock, já envia o cookie NOVO que a primeira recebeu.
let inFlight: Promise<boolean> | null = null;

export function refreshSession(): Promise<boolean> {
  inFlight ??= runExclusive(doRefresh).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

function runExclusive(fn: () => Promise<boolean>): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.locks) return navigator.locks.request("cardiotriagem-refresh", fn) as unknown as Promise<boolean>;
  return fn();
}

async function doRefresh(): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${API_BASE}/auth/refresh`, { method: "POST", credentials: "same-origin", headers: COMMON_HEADERS });
    if (res.ok) {
      const data = (await res.json()) as { accessToken: string; user: PublicUser };
      setSession(data.accessToken, data.user);
      return true;
    }
    // 409 = outra aba renovou no mesmo instante; o cookie novo já chegou. Tenta de novo.
    if (res.status === 409) {
      await new Promise((r) => setTimeout(r, 250));
      continue;
    }
    break;
  }
  clearSession();
  return false;
}

// ---------- Requisições da aplicação ----------

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  /** Rotas de login/recuperação não tentam refresh. */
  anonymous?: boolean;
}

export async function apiFetch<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const send = () => {
    const token = getAccessToken();
    return fetch(`${API_BASE}${path}`, {
      method: opts.method ?? "GET",
      credentials: "same-origin",
      headers: {
        ...COMMON_HEADERS,
        ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token && !opts.anonymous ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  };

  let res = await send();
  // 401 em rota protegida: tenta renovar UMA vez e repete a requisição.
  // Se a renovação falhar, a sessão é limpa e a interface manda para o login.
  if (res.status === 401 && !opts.anonymous) {
    if (await refreshSession()) res = await send();
  }
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
