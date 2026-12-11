import { redirect } from "@tanstack/react-router";
import { ensureSession } from "./actions";
import { getAuthState, hasPermission } from "./session";

/**
 * Guardas de rota do FRONTEND.
 *
 * Elas melhoram a experiência (ninguém vê uma tela que vai falhar), mas NÃO
 * protegem dados: qualquer pessoa pode editar o JavaScript no navegador e pular
 * estas checagens. A proteção real está no backend, que recusa a requisição.
 * Por isso uma permissão é sempre checada nos DOIS lados.
 */

/** Exige usuário autenticado. Sem sessão => /login, lembrando para onde voltar. */
export async function requireAuth({ location }: { location: { href: string } }) {
  if (!(await ensureSession())) {
    throw redirect({ to: "/login", search: { redirect: location.href } });
  }
}

/** Exige uma permissão específica. Sem ela => /acesso-negado (equivalente visual ao 403). */
export const requirePermission = (permission: string) => () => {
  if (!hasPermission(getAuthState().user, permission)) {
    throw redirect({ to: "/acesso-negado" });
  }
};

/**
 * Só aceita voltar para caminhos INTERNOS após o login. Sem isso,
 * /login?redirect=https://site-falso.com seria um "open redirect" útil para phishing.
 */
export function safeRedirectTarget(target: unknown): string {
  if (typeof target !== "string" || !target.startsWith("/") || target.startsWith("//") || target.includes("\\")) return "/";
  // Voltar para a própria tela de login depois de logar deixaria o usuário preso nela.
  if (target === "/login" || target.startsWith("/login?") || target.startsWith("/login/") || target.startsWith("/login#")) return "/";
  return target;
}
