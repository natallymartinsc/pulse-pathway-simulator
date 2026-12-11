import { createFileRoute } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import { Activity, ArrowRight, FileCheck2, HeartPulse, Timer, Wifi } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { withCentral } from "@/components/ecg/with-central";
import { requirePermission } from "@/lib/auth/guards";
import type { CentralSnapshot } from "@shared/api/types";
import { basePriority, effectivePriority, isOpen, sortQueue } from "@shared/ecg/priority-engine";
import { fmtTime, fmtWait, PageHeader, PriorityBadge, Stat, StatusBadge, useNow } from "@/components/ecg/ui-bits";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_app/")({
  head: () => ({ meta: [{ title: "Dashboard — CardioTriagem" }, { name: "description", content: "Dashboard da plataforma de priorização de ECGs." }, { property: "og:title", content: "Dashboard — CardioTriagem" }, { property: "og:description", content: "Dashboard da plataforma de priorização de ECGs." }] }),
  beforeLoad: requirePermission("exams:read"),
  component: withCentral(Dashboard),
});

function Dashboard({ store }: { store: CentralSnapshot }) {
  const now = useNow(10000);
  const open = store.exams.filter(isOpen);
  const queue = sortQueue(store.exams, now, store.config);
  const critical = queue.filter((e) => effectivePriority(e, now, store.config).priority === "P0");
  const high = queue.filter((e) => effectivePriority(e, now, store.config).priority === "P1");
  const waitingReport = open.filter((e) => e.status === "aguardando_laudo" || e.status === "contingencia");
  const pendingAi = open.filter((e) => ["recebido", "validando", "aguardando_ia", "contingencia"].includes(e.status));
  const signed = store.exams.filter((e) => e.status === "assinado" || e.status === "laudado");
  const averageWait = waitingReport.length ? Math.round(waitingReport.reduce((sum, e) => sum + (now - e.receivedAt), 0) / waitingReport.length / 60000) : 0;
  const hourly = Array.from({ length: 8 }, (_, i) => {
    const hour = new Date(now); hour.setMinutes(0, 0, 0); hour.setHours(hour.getHours() - 7 + i);
    const next = hour.getTime() + 3600000;
    return { hora: fmtTime(hour.getTime()), recebidos: store.exams.filter((e) => e.receivedAt >= hour.getTime() && e.receivedAt < next).length, laudados: signed.filter((e) => e.reportedAt && e.reportedAt >= hour.getTime() && e.reportedAt < next).length };
  });
  const priorities = (["P0", "P1", "P2", "P3", "NC"] as const).map((p) => ({ name: p, total: queue.filter((e) => effectivePriority(e, now, store.config).priority === p).length, fill: `var(--${p.toLowerCase()})` }));
  const findings = store.exams.flatMap((e) => e.ai?.findings ?? []).reduce<Record<string, number>>((acc, f) => { acc[f.label] = (acc[f.label] ?? 0) + 1; return acc; }, {});
  const topFindings = Object.entries(findings).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, total]) => ({ name: name.replace(" suspeito", ""), total }));

  return <div className="mx-auto max-w-400">
    <PageHeader title="Visão geral da central" subtitle="Acompanhamento operacional dos exames e tempos de resposta."><div className="flex items-center gap-2 rounded-md border bg-card px-3 py-2 text-xs"><span className={`h-2 w-2 rounded-full ${store.aiOnline ? "bg-ok animate-pulse-dot" : "bg-p0"}`} />Serviço de IA {store.aiOnline ? "operacional" : "indisponível"}</div></PageHeader>
    <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Stat label="ECGs recebidos hoje" value={store.exams.filter((e) => new Date(e.receivedAt).toDateString() === new Date(now).toDateString()).length} hint="Atualização em tempo real" />
      <Stat label="Aguardando triagem IA" value={pendingAi.filter((e) => !e.ai).length} hint={store.aiOnline ? "Processamento automático ativo" : "Fluxo de contingência humana"} tone="P2" />
      <Stat label="Aguardando laudo" value={waitingReport.length} hint={`${open.filter((e) => e.status === "em_laudo").length} em atendimento`} tone="P3" />
      <Stat label="Prioridade crítica" value={critical.length} hint="Requer atenção imediata conforme protocolo" tone="P0" />
      <Stat label="Alta prioridade" value={high.length} hint="Avaliação médica acelerada" tone="P1" />
      <Stat label="Laudos concluídos" value={signed.length} hint="Laudados ou assinados" tone="ok" />
      <Stat label="Espera média" value={fmtWait(averageWait * 60000)} hint="Exames aguardando laudo" />
      <Stat label="Dentro do prazo" value={`${open.length ? Math.round((open.filter((e) => (now - e.receivedAt) / 60000 <= store.config.slaMinutes[basePriority(e)]).length / open.length) * 100) : 100}%`} hint="SLA operacional configurado" tone="ok" />
    </div>

    <section className="mb-5 rounded-xl border border-p0/30 bg-card p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h2 className="flex items-center gap-2 text-sm font-semibold"><HeartPulse className="h-4 w-4 text-p0" />Fila de atenção imediata</h2><p className="mt-1 text-xs text-muted-foreground">Casos prioritários para revisão médica. A classificação é auxiliar e não constitui diagnóstico.</p></div><Link to="/fila" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">Abrir fila completa <ArrowRight className="h-3.5 w-3.5" /></Link></div>
      {critical.length + high.length === 0 ? <div className="rounded-lg bg-muted/50 p-4 text-sm text-muted-foreground">Nenhum exame P0 ou P1 aguardando avaliação neste momento.</div> : <div className="grid gap-2 lg:grid-cols-2">{[...critical, ...high].slice(0, 4).map((e) => { const p = effectivePriority(e, now, store.config); const patient = store.patients.find((x) => x.id === e.patientId); return <Link key={e.id} to="/ecg/$id" params={{ id: e.id }} className="flex items-center gap-3 rounded-lg border p-3 transition-colors hover:bg-muted/50"><PriorityBadge p={p.priority} escalated={p.escalated} /><div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{patient?.name ?? "Paciente"}<span className="ml-2 font-mono text-xs font-normal text-muted-foreground">{e.code}</span></div><div className="mt-1 truncate text-xs text-muted-foreground">{e.ai?.findings[0]?.label ?? (e.status === "contingencia" ? "Triagem humana necessária" : "Análise em andamento")} · {e.unit}</div></div><div className="text-right"><div className="font-mono text-xs font-semibold">{fmtWait(now - e.receivedAt)}</div><StatusBadge s={e.status} /></div></Link>; })}</div>}
    </section>

    <div className="grid gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2"><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Activity className="h-4 w-4 text-primary" />Volume de exames · últimas 8 horas</CardTitle></CardHeader><CardContent><div className="h-64"><ResponsiveContainer width="100%" height="100%"><LineChart data={hourly} margin={{ left: -18, right: 8, top: 8 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" /><XAxis dataKey="hora" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} /><Tooltip /><Line type="monotone" dataKey="recebidos" name="Recebidos" stroke="var(--chart-1)" strokeWidth={2} dot={false} /><Line type="monotone" dataKey="laudados" name="Laudados" stroke="var(--ok)" strokeWidth={2} dot={false} /></LineChart></ResponsiveContainer></div><div className="flex justify-center gap-5 text-xs text-muted-foreground"><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-primary" />Recebidos</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-ok" />Laudados</span></div></CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Timer className="h-4 w-4 text-primary" />Fila por prioridade</CardTitle></CardHeader><CardContent><div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={priorities} layout="vertical" margin={{ left: 0, right: 16 }}><CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" /><XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} /><YAxis type="category" dataKey="name" width={38} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="total" name="Exames" radius={[0, 4, 4, 0]}>{priorities.map((p) => <Cell key={p.name} fill={p.fill} />)}</Bar></BarChart></ResponsiveContainer></div></CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Achados mais sinalizados</CardTitle></CardHeader><CardContent>{topFindings.length ? <div className="space-y-3">{topFindings.map((f) => <div key={f.name}><div className="mb-1 flex justify-between gap-2 text-xs"><span className="truncate">{f.name}</span><span className="font-mono text-muted-foreground">{f.total}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, f.total / Math.max(...topFindings.map((x) => x.total)) * 100)}%` }} /></div></div>)}</div> : <p className="text-xs text-muted-foreground">Nenhum resultado de IA disponível ainda.</p>}<p className="mt-4 border-t pt-3 text-[11px] text-muted-foreground">Sinalizações automatizadas de demonstração; não representam diagnósticos.</p></CardContent></Card>
      <Card className="xl:col-span-2"><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><FileCheck2 className="h-4 w-4 text-ok" />Atividade recente da fila <span className="ml-auto flex items-center gap-1 text-[11px] font-normal text-muted-foreground"><Wifi className="h-3 w-3" />Atualização automática</span></CardTitle></CardHeader><CardContent className="p-0"><div className="divide-y">{queue.slice(0, 5).map((e) => { const patient = store.patients.find((p) => p.id === e.patientId); const p = effectivePriority(e, now, store.config); return <div key={e.id} className="flex items-center gap-3 px-5 py-3"><PriorityBadge p={p.priority} compact /><div className="min-w-0 flex-1"><div className="truncate text-xs font-medium">{patient?.name} <span className="font-mono text-muted-foreground">{e.code}</span></div><div className="truncate text-[11px] text-muted-foreground">{e.unit}</div></div><span className="hidden text-xs text-muted-foreground sm:inline">{fmtWait(now - e.receivedAt)}</span><Link to="/ecg/$id" params={{ id: e.id }} className="text-xs font-medium text-primary hover:underline">Revisar</Link></div>; })}</div><div className="border-t px-5 py-3"><Link to="/fila" className="text-xs font-medium text-primary hover:underline">Ver todos os {queue.length} exames na fila <ArrowRight className="inline h-3 w-3" /></Link></div></CardContent></Card>
    </div>
  </div>;
}
