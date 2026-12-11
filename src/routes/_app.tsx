import { createFileRoute, Outlet, useNavigate, useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppShell } from "@/components/ecg/AppShell";
import { HeartLoader } from "@/components/brand";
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
  pendingComponent: () => <HeartLoader label="Verificando sessão…" size={64} className="min-h-screen" />,
  component: ProtectedLayout,
});

function ProtectedLayout() {
  const { status } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const router = useRouter();

  // A sessão pode acabar com a tela aberta (logout, logout em outra aba, refresh
  // recusado, conta desativada). Nesse caso: limpa os dados em cache e vai para o login.
  //
  // A URL é lida AQUI DENTRO, e não como dependência do efeito: a própria navegação
  // muda a URL, o que re-executaria o efeito e geraria /login?redirect=/login?redirect=...
  // em loop infinito ("Maximum update depth exceeded").
  useEffect(() => {
    if (status !== "anonymous") return;
    queryClient.clear();
    const { pathname, href } = router.state.location;
    if (pathname === "/login") return;
    void navigate({ to: "/login", search: { redirect: href }, replace: true });
  }, [status, navigate, queryClient, router]);

  if (status !== "authenticated") return null;
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}
