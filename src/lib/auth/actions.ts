import type { QueryClient } from "@tanstack/react-query";
import { API_BASE, apiFetch, refreshSession } from "@/lib/api/client";
import type { PublicUser } from "@shared/api/types";
import { broadcastLogout, clearSession, getAuthState, setSession } from "./session";

export async function login(email: string, password: string) {
  const data = await apiFetch<{ accessToken: string; user: PublicUser }>("/auth/login", {
    method: "POST",
    body: { email, password },
    anonymous: true,
  });
  setSession(data.accessToken, data.user);
  return data.user;
}

/**
 * Restaura a sessão depois de um F5: o access token sumiu da memória, mas o
 * cookie HttpOnly de refresh continua no navegador. Uma chamada a /refresh
 * devolve um access token novo. Memorizado para várias rotas não dispararem juntas.
 */
let restoring: Promise<boolean> | null = null;
export function ensureSession(): Promise<boolean> {
  const { status } = getAuthState();
  if (status === "authenticated") return Promise.resolve(true);
  restoring ??= refreshSession().finally(() => {
    restoring = null;
  });
  return restoring;
}

async function endSession(path: string, queryClient: QueryClient, useBearer: boolean) {
  try {
    if (useBearer) await apiFetch(path, { method: "POST" });
    else await fetch(`${API_BASE}${path}`, { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "fetch" } });
  } finally {
    // Mesmo se a rede falhar, a interface esquece tudo: token, usuário e dados em cache.
    clearSession();
    queryClient.clear();
    broadcastLogout();
  }
}

export const logout = (queryClient: QueryClient) => endSession("/auth/logout", queryClient, false);
export const logoutEverywhere = (queryClient: QueryClient) => endSession("/auth/logout-all", queryClient, true);

export const requestPasswordReset = (email: string) =>
  apiFetch<{ message: string }>("/auth/password/forgot", { method: "POST", body: { email }, anonymous: true });

export const resetPassword = (token: string, newPassword: string) =>
  apiFetch<void>("/auth/password/reset", { method: "POST", body: { token, newPassword }, anonymous: true });
