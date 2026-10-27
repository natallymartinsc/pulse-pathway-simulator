import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { Activity, BarChart3, Bell, BrainCircuit, FileCheck2, HeartPulse, LayoutDashboard, ListOrdered, Moon, Settings, Sun, Users, Wifi, WifiOff } from "lucide-react";
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { actions, CURRENT_USER, initDemo, useEcgStore } from "@/lib/ecg/store";
import { DemoBadge, fmtTime, useNow } from "./ui-bits";

const NAV = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard },
  { title: "Fila de ECGs", url: "/fila", icon: ListOrdered },
  { title: "Exames laudados", url: "/laudados", icon: FileCheck2 },
  { title: "Pacientes", url: "/pacientes", icon: Users },
  { title: "Análises de IA", url: "/ia", icon: BrainCircuit },
  { title: "Indicadores", url: "/indicadores", icon: BarChart3 },
  { title: "Configurações", url: "/configuracoes", icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { initDemo(); setReady(true); }, []);
  const path = useRouterState({ select: (r) => r.location.pathname });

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
                  {NAV.map((n) => {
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
          {ready ? <TopBar /> : <div className="h-14 border-b" />}
          <main className="flex-1 p-6">{ready ? children : <div className="text-sm text-muted-foreground">Carregando ambiente de demonstração…</div>}</main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function TopBar() {
  const s = useEcgStore();
  const now = useNow(30000);
  const pending = s.notifications.filter((n) => !n.ack);
  const [dark, setDark] = useState(false);
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-card/90 px-4 backdrop-blur">
      <SidebarTrigger />
      <div className="hidden text-sm md:block">
        <span className="font-medium">Central de Laudos — Instituição Demo</span>
        <span className="mx-2 text-muted-foreground">·</span>
        <span className="text-muted-foreground">{new Date(now).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" })}</span>
      </div>
      <DemoBadge className="hidden lg:inline-flex" />
      <div className="ml-auto flex items-center gap-2">
        <button onClick={actions.toggleSim} className="hidden items-center gap-1.5 rounded-md border px-2 py-1 text-xs sm:flex" title="Chegada simulada de ECGs">
          <Activity className={s.simRunning ? "h-3.5 w-3.5 text-ok" : "h-3.5 w-3.5 text-muted-foreground"} />
          {s.simRunning ? "Simulação ativa" : "Simulação pausada"}
        </button>
        <button onClick={actions.toggleAi} className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs" title="Clique para simular indisponibilidade">
          {s.aiOnline ? <Wifi className="h-3.5 w-3.5 text-ok" /> : <WifiOff className="h-3.5 w-3.5 text-p0" />}
          <span className={s.aiOnline ? "" : "text-p0"}>IA {s.aiOnline ? "conectada" : "indisponível"}</span>
          <span className={`h-1.5 w-1.5 rounded-full ${s.aiOnline ? "bg-ok animate-pulse-dot" : "bg-p0"}`} />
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
              {s.notifications.length === 0 && <div className="p-3 text-sm text-muted-foreground">Nenhum alerta.</div>}
              {s.notifications.map((n) => (
                <div key={n.id} className="flex items-center gap-2 border-b px-3 py-2 text-sm last:border-0">
                  <span className={`h-2 w-2 rounded-full ${n.ack ? "bg-pu" : "bg-p0 animate-pulse-dot"}`} />
                  <Link to="/ecg/$id" params={{ id: n.examId }} className="font-mono text-xs hover:underline">{n.examId}</Link>
                  <span className="text-xs text-muted-foreground">{fmtTime(n.at)}</span>
                  {n.ack ? <span className="ml-auto text-[11px] text-muted-foreground">Ciente {fmtTime(n.ack.at)}</span>
                    : <Button size="sm" variant="outline" className="ml-auto h-6 text-xs" onClick={() => actions.ack(n.id)}>Confirmar ciência</Button>}
                </div>
              ))}
            </div>
          </PopoverContent>
        </Popover>
        <Button variant="ghost" size="icon" onClick={() => setDark(!dark)} aria-label="Alternar tema">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</Button>
        <div className="flex items-center gap-2 border-l pl-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-xs font-semibold">HD</div>
          <div className="hidden leading-tight xl:block">
            <div className="text-xs font-medium">{CURRENT_USER}</div>
            <div className="text-[11px] text-muted-foreground">Médica laudadora</div>
          </div>
        </div>
      </div>
    </header>
  );
}
