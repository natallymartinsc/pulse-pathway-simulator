import { useSyncExternalStore } from "react";
import type { PublicUser } from "@shared/api/types";

/**
 * Estado de autenticação do navegador.
 *
 * ONDE fica cada token (e por quê):
 * - Access token: SÓ NA MEMÓRIA (esta variável). Não vai para localStorage nem
 *   sessionStorage, que qualquer script da página (inclusive um injetado por XSS)
 *   consegue ler e exfiltrar. Ao recarregar a página ele some, e isso é proposital:
 *   recuperamos a sessão pelo refresh token.
 * - Refresh token: cookie HttpOnly. O JavaScript nunca o vê; o navegador o envia
 *   sozinho, só para /api/auth.
 *
 * Importante: este estado serve para a INTERFACE (mostrar menu, redirecionar).
 * Ele NÃO é segurança. Quem decide o que pode ser feito é sempre o backend.
 */
export type AuthStatus = "unknown" | "authenticated" | "anonymous";
export interface AuthState {
  status: AuthStatus;
  user: PublicUser | null;
}

let accessToken: string | null = null;
let state: AuthState = { status: "unknown", user: null };
const listeners = new Set<() => void>();

function emit(next: AuthState) {
  state = next;
  listeners.forEach((l) => l());
}

export const getAccessToken = () => accessToken;
export const getAuthState = () => state;

export function setSession(token: string, user: PublicUser) {
  accessToken = token;
  emit({ status: "authenticated", user });
}

export function clearSession() {
  accessToken = null;
  if (state.status !== "anonymous") emit({ status: "anonymous", user: null });
}

export function subscribeAuth(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const serverSnapshot: AuthState = { status: "unknown", user: null };
export function useAuth(): AuthState {
  return useSyncExternalStore(subscribeAuth, getAuthState, () => serverSnapshot);
}

export function hasPermission(user: PublicUser | null, permission: string) {
  return !!user && user.permissions.includes(permission);
}

export function usePermission(permission: string) {
  return hasPermission(useAuth().user, permission);
}

// ---------- Sincronização entre abas ----------
// Logout em uma aba encerra a sessão nas outras (o cookie é compartilhado e já foi revogado).
type TabMessage = { type: "logout" };
// Só no NAVEGADOR. O Node 22 também tem BroadcastChannel, e um canal com listener mantém
// o processo vivo para sempre: no build do GitHub Pages (pré-geração do HTML, que carrega
// este módulo no servidor) o `npm run build` terminava o trabalho e nunca encerrava.
const channel = typeof window !== "undefined" && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("cardiotriagem-auth") : null;

export function broadcastLogout() {
  channel?.postMessage({ type: "logout" } satisfies TabMessage);
}

channel?.addEventListener("message", (event: MessageEvent<TabMessage>) => {
  if (event.data?.type === "logout") clearSession();
});
