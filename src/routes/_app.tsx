import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppShell } from "@/components/ecg/AppShell";
import { requireAuth } from "@/lib/auth/guards";
import { useAuth } from "@/lib/auth/session";

/**
 * Layout protegido (rota "sem caminho": não aparece na URL).
 * Toda página dentro de src/routes/_app/ só renderiza com sessão válida.
 *
 * ssr: false — a sessão vive na memória do navegador (access token) e no cookie
 * de refresh restrito a /api/auth; o servidor de páginas não tem como saber quem
 * é o usuário, então estas telas são montadas só no cliente.
 */
export const Route = createFileRoute("/_app")({
  ssr: false,
  beforeLoad: requireAuth,
  pendingComponent: () => <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">Verificando sessão…</div>,
  component: ProtectedLayout,
});

function ProtectedLayout() {
  const { status } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const href = useRouterState({ select: (s) => s.location.href });

  // A sessão pode acabar com a tela aberta (logout em outra aba, refresh recusado,
  // conta desativada). Nesse caso: limpa os dados em cache e vai para o login.
  useEffect(() => {
    if (status === "anonymous") {
      queryClient.clear();
      void navigate({ to: "/login", search: { redirect: href }, replace: true });
    }
  }, [status, navigate, queryClient, href]);

  if (status !== "authenticated") return null;
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
