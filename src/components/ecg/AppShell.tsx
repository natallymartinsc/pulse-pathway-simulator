import { Link, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Activity, BarChart3, Bell, BrainCircuit, FileCheck2, HeartPulse, LayoutDashboard, ListOrdered, LogOut, Moon, Settings, Sun, Users, Wifi, WifiOff } from "lucide-react";
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { useAck, useCentral, useSetAiOnline, useSimulateArrival } from "@/lib/api/hooks";
import { logout, logoutEverywhere } from "@/lib/auth/actions";
import { hasPermission, useAuth, usePermission } from "@/lib/auth/session";
import { DemoBadge, fmtTime, useNow } from "./ui-bits";

/** Cada item declara a permissão exigida: o menu só mostra o que o perfil pode abrir. */
const NAV = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard, permission: "exams:read" },
  { title: "Fila de ECGs", url: "/fila", icon: ListOrdered, permission: "exams:read" },
  { title: "Exames laudados", url: "/laudados", icon: FileCheck2, permission: "exams:read" },
  { title: "Pacientes", url: "/pacientes", icon: Users, permission: "patients:read" },
  { title: "Análises de IA", url: "/ia", icon: BrainCircuit, permission: "exams:read" },
  { title: "Indicadores", url: "/indicadores", icon: BarChart3, permission: "metrics:read" },
  { title: "Configurações", url: "/configuracoes", icon: Settings, permission: "settings:read" },
] as const;

const ROLE_LABEL = { DOCTOR: "Médico(a) laudador(a)", MANAGER: "Gestão da central", ADMIN: "Administração" } as const;

export function AppShell({ children }: { children: ReactNode }) {
  const path = useRouterState({ select: (r) => r.location.pathname });
  const { user } = useAuth();
  const items = NAV.filter((n) => hasPermission(user, n.permission));

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full">
        <Sidebar collapsible="icon">
          <SidebarHeader className="px-3 py-4">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground"><HeartPulse className="h-4 w-4" /></div>
              <div className="leading-tight group-data-[collapsible=icon]:hidden">
                <div className="text-sm font-semibold text-sidebar-accent-foreground">CardioTriagem</div>
                <div className="text-[11px] text-sidebar-foreground/70">Priorização de ECG</div>
              </div>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  {items.map((n) => {
                    const active = n.url === "/" ? path === "/" : path.startsWith(n.url) || (n.url === "/fila" && path.startsWith("/ecg"));
                    return (
                      <SidebarMenuItem key={n.url}>
                        <SidebarMenuButton asChild isActive={active} tooltip={n.title}>
                          <Link to={n.url}><n.icon /><span>{n.title}</span></Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <main className="flex-1 p-6">{children}</main>
        </div>
      </div>
    </SidebarProvider>
  );
}

/** Chegada contínua de exames simulados: só para quem tem demo:simulate (o backend confere de novo). */
function useSimulationLoop(enabled: boolean) {
  const simulate = useSimulateArrival();
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => simulate.mutate(), 20_000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
}

function TopBar() {
  const { user } = useAuth();
  const central = useCentral();
  const canSimulate = usePermission("demo:simulate");
  const canAck = usePermission("exams:ack");
  const queryClient = useQueryClient();
  const setAi = useSetAiOnline();
  const ack = useAck();
  const now = useNow(30000);
  const [simRunning, setSimRunning] = useState(false);
  const [dark, setDark] = useState(false);
  useSimulationLoop(canSimulate && simRunning);
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);

  const aiOnline = central.data?.aiOnline ?? true;
  // Alertas críticos = exames P0 da organização ainda sem ciência registrada.
  const alerts = (central.data?.exams ?? []).filter((e) => (e.manualPriority?.priority ?? e.decision?.priority) === "P0").slice(0, 20);
  const pending = alerts.filter((e) => !e.criticalAck);
  const initials = user?.name.replace(/^(Dra?\.)\s*/, "").split(" ").map((w) => w[0]).slice(0, 2).join("") ?? "?";

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-card/90 px-4 backdrop-blur">
      <SidebarTrigger />
      <div className="hidden text-sm md:block">
        <span className="font-medium">Central de Laudos</span>
        <span className="mx-2 text-muted-foreground">·</span>
        <span className="text-muted-foreground">{new Date(now).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" })}</span>
      </div>
      <DemoBadge className="hidden lg:inline-flex" />
      <div className="ml-auto flex items-center gap-2">
        {canSimulate && (
          <button onClick={() => setSimRunning(!simRunning)} className="hidden items-center gap-1.5 rounded-md border px-2 py-1 text-xs sm:flex" title="Chegada simulada de ECGs">
            <Activity className={simRunning ? "h-3.5 w-3.5 text-ok" : "h-3.5 w-3.5 text-muted-foreground"} />
            {simRunning ? "Simulação ativa" : "Simulação pausada"}
          </button>
        )}
        <button
          onClick={() => canSimulate && setAi.mutate(!aiOnline)}
          disabled={!canSimulate}
          className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs disabled:cursor-default"
          title={canSimulate ? "Clique para simular indisponibilidade" : "Estado do serviço de IA"}
        >
          {aiOnline ? <Wifi className="h-3.5 w-3.5 text-ok" /> : <WifiOff className="h-3.5 w-3.5 text-p0" />}
          <span className={aiOnline ? "" : "text-p0"}>IA {aiOnline ? "conectada" : "indisponível"}</span>
          <span className={`h-1.5 w-1.5 rounded-full ${aiOnline ? "bg-ok animate-pulse-dot" : "bg-p0"}`} />
        </button>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" className="relative" aria-label="Notificações">
              <Bell className="h-4 w-4" />
              {pending.length > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-p0 px-1 text-[10px] font-bold text-primary-foreground">{pending.length}</span>}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 p-0">
            <div className="border-b px-3 py-2 text-sm font-semibold">Alertas críticos (P0)</div>
            <div className="max-h-80 overflow-auto">
              {alerts.length === 0 && <div className="p-3 text-sm text-muted-foreground">Nenhum alerta.</div>}
              {alerts.map((e) => (
                <div key={e.id} className="flex items-center gap-2 border-b px-3 py-2 text-sm last:border-0">
                  <span className={`h-2 w-2 rounded-full ${e.criticalAck ? "bg-pu" : "bg-p0 animate-pulse-dot"}`} />
                  <Link to="/ecg/$id" params={{ id: e.id }} className="font-mono text-xs hover:underline">{e.code}</Link>
                  <span className="text-xs text-muted-foreground">{fmtTime(e.receivedAt)}</span>
                  {e.criticalAck ? <span className="ml-auto text-[11px] text-muted-foreground">Ciente {fmtTime(e.criticalAck.at)}</span>
                    : canAck && <Button size="sm" variant="outline" className="ml-auto h-6 text-xs" disabled={ack.isPending} onClick={() => ack.mutate(e.id)}>Confirmar ciência</Button>}
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>
        <Button variant="ghost" size="icon" onClick={() => setDark(!dark)} aria-label="Alternar tema">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex items-center gap-2 border-l pl-3 text-left" aria-label="Menu do usuário">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-xs font-semibold">{initials}</div>
              <div className="hidden leading-tight xl:block">
                <div className="text-xs font-medium">{user?.name}</div>
                <div className="text-[11px] text-muted-foreground">{user ? ROLE_LABEL[user.role] : ""}</div>
              </div>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{user?.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void logout(queryClient)}><LogOut className="mr-2 h-4 w-4" />Sair</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void logoutEverywhere(queryClient)}><LogOut className="mr-2 h-4 w-4" />Sair de todos os dispositivos</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
