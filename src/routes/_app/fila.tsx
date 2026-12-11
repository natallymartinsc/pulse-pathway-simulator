import { createFileRoute } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Search, SlidersHorizontal, ExternalLink, Clock3 } from "lucide-react";
import { withCentral } from "@/components/ecg/with-central";
import { requirePermission } from "@/lib/auth/guards";
import type { CentralSnapshot } from "@shared/api/types";
import { effectivePriority, sortQueue } from "@shared/ecg/priority-engine";
import { DemoBadge, fmtDateTime, fmtWait, NI, PageHeader, PriorityBadge, StatusBadge, useNow } from "@/components/ecg/ui-bits";
import { Input } from "@/components/ui/input";
import type { Priority } from "@shared/ecg/types";

export const Route = createFileRoute("/_app/fila")({
  head: () => ({ meta: [{ title: "Fila de ECGs — CardioTriagem" }, { name: "description", content: "Fila de ECGs da plataforma de priorização de ECGs." }, { property: "og:title", content: "Fila de ECGs — CardioTriagem" }, { property: "og:description", content: "Fila de ECGs da plataforma de priorização de ECGs." }] }),
  beforeLoad: requirePermission("exams:read"),
  component: withCentral(QueuePage),
});

function QueuePage({ store }: { store: CentralSnapshot }) {
  const now = useNow(10000);
  const [query, setQuery] = useState("");
  const [priority, setPriority] = useState("todas");
  const [status, setStatus] = useState("todos");
  const [unit, setUnit] = useState("todas");
  const [doctor, setDoctor] = useState("todos");
  const queue = useMemo(() => sortQueue(store.exams, now, store.config).filter((e) => {
    const patient = store.patients.find((p) => p.id === e.patientId);
    const q = query.trim().toLocaleLowerCase("pt-BR");
    const ep = effectivePriority(e, now, store.config).priority;
    return (!q || e.code.toLocaleLowerCase().includes(q) || patient?.name.toLocaleLowerCase("pt-BR").includes(q) || patient?.code.toLocaleLowerCase().includes(q))
      && (priority === "todas" || ep === priority)
      && (status === "todos" || e.status === status)
      && (unit === "todas" || e.unit === unit)
      && (doctor === "todos" || (doctor === "sem-responsavel" ? !e.assignedTo : e.assignedTo === doctor));
  }), [store.exams, store.patients, store.config, now, query, priority, status, unit, doctor]);
  const openCount = store.exams.filter((e) => ["recebido", "validando", "aguardando_ia", "contingencia", "aguardando_laudo", "em_laudo"].includes(e.status)).length;
  const waitingCount = queue.filter((e) => e.status !== "em_laudo").length;

  return <div className="mx-auto max-w-400">
    <PageHeader title="Fila de ECGs" subtitle={`${openCount} exames em aberto · ${waitingCount} aguardando atendimento`}><DemoBadge /></PageHeader>
    <div className="mb-4 grid gap-2 rounded-xl border bg-card p-3 md:grid-cols-2 xl:grid-cols-5">
      <label className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-9" placeholder="Paciente ou ID do exame" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar paciente ou exame" /></label>
      <SelectFilter label="Prioridade" value={priority} onChange={setPriority} options={[["todas", "Todas as prioridades"], ["P0", "P0 · Crítico"], ["P1", "P1 · Alta"], ["P2", "P2 · Intermediária"], ["P3", "P3 · Rotina"], ["NC", "Não classificado"]]} />
      <SelectFilter label="Status" value={status} onChange={setStatus} options={[["todos", "Todos os status"], ["aguardando_laudo", "Aguardando laudo"], ["em_laudo", "Em laudo"], ["contingencia", "Contingência humana"], ["aguardando_ia", "Aguardando IA"], ["recebido", "Recebido"], ["validando", "Validando"]]} />
      <SelectFilter label="Unidade" value={unit} onChange={setUnit} options={[["todas", "Todas as unidades"], ...Array.from(new Set(store.exams.map((e) => e.unit))).sort().map((u) => [u, u] as [string, string])]} />
      <SelectFilter label="Responsável" value={doctor} onChange={setDoctor} options={[["todos", "Todos os responsáveis"], ["sem-responsavel", "Sem responsável"], ...Array.from(new Map(store.exams.filter((e) => e.assignedTo).map((e) => [e.assignedTo!, e.assignedToName ?? "—"]))).map(([id, name]) => [id, name] as [string, string])]} />
    </div>
    <div className="mb-3 flex items-center justify-between text-xs text-muted-foreground"><span className="flex items-center gap-1"><SlidersHorizontal className="h-3.5 w-3.5" />Ordenação: prioridade efetiva, consumo do prazo e horário de recebimento</span><span>{queue.length} resultado{queue.length === 1 ? "" : "s"}</span></div>
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="overflow-x-auto">
        <table className="w-full min-w-295 border-collapse text-left text-xs">
          <thead className="bg-muted/70 text-[10px] uppercase tracking-wide text-muted-foreground"><tr>{["#", "Prioridade", "Exame / paciente", "Idade · sexo", "Unidade", "Realizado", "Recebido", "Sinalização automatizada", "Espera", "Status", "Médico", "Ação"].map((h) => <th key={h} className="whitespace-nowrap px-3 py-3 font-semibold">{h}</th>)}</tr></thead>
          <tbody className="divide-y">
            {queue.map((e, i) => {
              const patient = store.patients.find((p) => p.id === e.patientId);
              const eff = effectivePriority(e, now, store.config);
              const finding = e.ai?.findings[0];
              const score = finding ? ` · ${(finding.score * 100).toFixed(0)}%` : "";
              return <tr key={e.id} className={`transition-colors hover:bg-muted/40 ${now - e.receivedAt < 15_000 ? "animate-row-flash" : ""}`}>
                <td className="px-3 py-3 font-mono text-muted-foreground">{String(i + 1).padStart(2, "0")}</td>
                <td className="px-3 py-3"><PriorityBadge p={eff.priority} escalated={eff.escalated} /></td>
                <td className="px-3 py-3"><div className="font-mono font-semibold text-foreground">{e.code}</div><div className="mt-1 whitespace-nowrap font-medium">{patient?.name ?? NI}</div><div className="font-mono text-[10px] text-muted-foreground">{patient?.code ?? NI}</div></td>
                <td className="whitespace-nowrap px-3 py-3">{patient ? `${Math.floor((now - new Date(patient.birthDate).getTime()) / (365.25 * 86400000))} anos` : NI}<div className="mt-1 text-muted-foreground">{patient?.sex === "F" ? "Feminino" : patient?.sex === "M" ? "Masculino" : NI}</div></td>
                <td className="px-3 py-3">{e.unit}</td>
                <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{fmtDateTime(e.performedAt)}</td>
                <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{fmtDateTime(e.receivedAt)}</td>
                <td className="max-w-52.5 px-3 py-3"><div className="truncate" title={finding?.label ?? "Sem resultado disponível"}>{finding?.label ?? (e.status === "contingencia" ? "Triagem humana necessária" : e.ai ? "Nenhuma regra prioritária sinalizada" : "Análise pendente")}</div><div className="mt-1 text-[10px] text-muted-foreground">{finding ? `Score auxiliar${score}` : e.ai?.analysis_status ?? "Não classificado"}</div></td>
                <td className="whitespace-nowrap px-3 py-3"><span className={`inline-flex items-center gap-1 font-mono ${eff.escalated ? "font-semibold text-p1" : ""}`}><Clock3 className="h-3 w-3" />{fmtWait(now - e.receivedAt)}</span></td>
                <td className="px-3 py-3"><StatusBadge s={e.status} /></td>
                <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">{e.assignedToName ?? "—"}</td>
                <td className="px-3 py-3"><Link to="/ecg/$id" params={{ id: e.id }} className="inline-flex items-center gap-1 whitespace-nowrap rounded-md bg-primary px-2.5 py-1.5 font-medium text-primary-foreground hover:bg-primary/90">Visualizar ECG <ExternalLink className="h-3 w-3" /></Link></td>
              </tr>;
            })}
            {queue.length === 0 && <tr><td colSpan={12} className="px-4 py-12 text-center text-sm text-muted-foreground">Nenhum exame corresponde aos filtros selecionados.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4 py-3 text-[11px] text-muted-foreground"><span>Prioridades propostas para demonstração; prazos e regras devem ser validados por protocolo institucional.</span><span>Exames em laudo permanecem atribuídos ao profissional responsável.</span></div>
    </div>
  </div>;
}

function SelectFilter({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: [string, string][] }) {
  return <div><label className="sr-only" htmlFor={`filter-${label}`}>{label}</label><select id={`filter-${label}`} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-xs text-foreground"><option disabled value="">{label}</option>{options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select></div>;
}
