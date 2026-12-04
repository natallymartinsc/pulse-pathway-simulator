import { createFileRoute } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Activity, AlertTriangle, ArrowLeft, Check, Clock3, FileText, History, ShieldAlert, UserRound, WifiOff } from "lucide-react";
import { EcgViewer } from "@/components/ecg/EcgViewer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { actions, CURRENT_USER, getSignal, patientOf, useEcgStore } from "@/lib/ecg/store";
import { basePriority, isOpen } from "@/lib/ecg/priority-engine";
import { DemoBadge, fmtDateTime, fmtWait, NI, PageHeader, PriorityBadge, StatusBadge, useNow } from "@/components/ecg/ui-bits";
import type { Priority } from "@/lib/ecg/types";

export const Route = createFileRoute("/ecg/$id")({
  head: () => ({ meta: [{ title: "Visualização de ECG — CardioTriagem" }, { name: "description", content: "Visualização de ECG da plataforma de priorização de ECGs." }, { property: "og:title", content: "Visualização de ECG — CardioTriagem" }, { property: "og:description", content: "Visualização de ECG da plataforma de priorização de ECGs." }] }),
  component: ExamPage,
});

function ExamPage() {
  const { id } = Route.useParams();
  const store = useEcgStore();
  const exam = store.exams.find((e) => e.id === id);
  const now = useNow(10000);
  const [report, setReport] = useState(exam?.report?.text ?? "");
  const [manualPriority, setManualPriority] = useState<Priority>(exam?.manualPriority?.priority ?? exam?.decision?.priority ?? "NC");
  const [justification, setJustification] = useState("");
  if (!exam) return <div className="mx-auto max-w-3xl py-10"><PageHeader title="Exame não encontrado" subtitle="O exame pode ter sido removido da demonstração." /><Button asChild variant="outline"><Link to="/fila"><ArrowLeft className="mr-2 h-4 w-4" />Voltar à fila</Link></Button></div>;
  const patient = patientOf(store, exam);
  const signal = getSignal(exam.id);
  const previous = store.exams.filter((e) => e.patientId === exam.patientId && e.id !== exam.id && (e.status === "laudado" || e.status === "assinado")).sort((a, b) => b.performedAt - a.performedAt);
  const waiting = isOpen(exam) ? fmtWait(now - exam.receivedAt) : "Concluído";
  const locked = exam.status === "em_laudo" && exam.assignedTo && exam.assignedTo !== CURRENT_USER;

  return <div className="mx-auto max-w-425">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div className="flex items-center gap-2"><Button asChild size="sm" variant="ghost"><Link to="/fila"><ArrowLeft className="mr-1 h-4 w-4" />Fila</Link></Button><span className="font-mono text-sm font-semibold">{exam.id}</span><DemoBadge /></div><div className="flex items-center gap-2"><PriorityBadge p={exam.manualPriority?.priority ?? exam.decision?.priority ?? "NC"} /><StatusBadge s={exam.status} /></div></div>
    <PageHeader title={patient?.name ?? NI} subtitle={`${patient?.id ?? NI} · ${exam.unit} · Recebido ${fmtDateTime(exam.receivedAt)}`} />
    {locked && <div className="mb-4 flex items-center gap-2 rounded-lg border border-p1/40 bg-p1/10 p-3 text-sm"><ShieldAlert className="h-4 w-4 text-p1" />Em atendimento por {exam.assignedTo}; a atribuição está protegida e não será alterada automaticamente.</div>}
    <div className="grid items-start gap-4 2xl:grid-cols-[250px_minmax(500px,1fr)_340px]">
      <aside className="space-y-4">
        <Card><CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><UserRound className="h-4 w-4 text-primary" />Dados do paciente</CardTitle></CardHeader><CardContent className="space-y-3 text-xs">
          <Info label="Nome completo" value={patient?.name ?? NI} /><Info label="Identificador" value={patient?.id ?? NI} /><Info label="Idade · nascimento" value={patient ? `${Math.floor((now - new Date(patient.birthDate).getTime()) / (365.25 * 86400000))} anos · ${new Date(`${patient.birthDate}T12:00:00`).toLocaleDateString("pt-BR")}` : NI} /><Info label="Sexo cadastrado" value={patient?.sex === "F" ? "Feminino" : patient?.sex === "M" ? "Masculino" : NI} /><Info label="Unidade de origem" value={exam.unit || NI} /><Info label="Data/hora do ECG" value={fmtDateTime(exam.performedAt)} /><Info label="Indicação clínica" value={exam.indication ?? NI} /><Info label="Sintomas" value={exam.symptoms ?? NI} /><Info label="Antecedentes" value={patient?.history ?? NI} />
        </CardContent></Card>
        <Card><CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><History className="h-4 w-4 text-primary" />Histórico disponível</CardTitle></CardHeader><CardContent>{previous.length ? <div className="space-y-3">{previous.map((old) => <Link key={old.id} to="/ecg/$id" params={{ id: old.id }} className="block rounded-md border p-2 hover:bg-muted/50"><div className="flex justify-between gap-2 font-mono text-[11px]"><span>{old.id}</span><span className="text-muted-foreground">{new Date(old.performedAt).toLocaleDateString("pt-BR")}</span></div><div className="mt-1 text-[11px] text-muted-foreground">{old.report?.text || "Laudo de demonstração"}</div></Link>)}</div> : <p className="text-xs text-muted-foreground">Nenhum exame anterior localizado.</p>}</CardContent></Card>
      </aside>

      <main className="min-w-0 space-y-4">
        <Card><CardHeader className="flex-row items-center justify-between pb-3"><CardTitle className="flex items-center gap-2 text-sm"><Activity className="h-4 w-4 text-primary" />Traçado eletrocardiográfico</CardTitle><span className="rounded bg-demo px-2 py-1 text-[10px] font-semibold text-demo-foreground">DEMONSTRAÇÃO</span></CardHeader><CardContent><EcgViewer signal={signal} /></CardContent></Card>
        <Card><CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><FileText className="h-4 w-4 text-primary" />Interpretação e laudo médico</CardTitle></CardHeader><CardContent><div className="mb-2 flex items-center justify-between text-xs text-muted-foreground"><span>A avaliação e o laudo são responsabilidade do profissional.</span><span>{exam.assignedTo ? `Responsável: ${exam.assignedTo.replace(" (demo)", "")}` : "Sem responsável"}</span></div><textarea value={report} onChange={(e) => setReport(e.target.value)} placeholder="Registre a interpretação médica e o laudo…" className="min-h-36 w-full resize-y rounded-md border bg-background p-3 text-sm outline-none ring-ring placeholder:text-muted-foreground focus:ring-2" /><div className="mt-3 flex flex-wrap items-center gap-2"><Button variant="outline" disabled={!!locked} onClick={() => actions.saveDraft(exam.id, report)}>Salvar rascunho</Button><Button disabled={!report.trim() || !!locked} onClick={() => actions.finalize(exam.id, report)}>Finalizar laudo</Button><Button variant="secondary" disabled={exam.status !== "laudado" || !!locked} onClick={() => actions.sign(exam.id)}><Check className="mr-1 h-4 w-4" />Assinar laudo</Button>{!exam.assignedTo && <Button variant="ghost" className="ml-auto" onClick={() => actions.assume(exam.id)}>Assumir exame</Button>}</div><p className="mt-3 text-[11px] text-muted-foreground">Assinatura digital real não implementada. Ação de assinatura nesta demonstração é simulada.</p></CardContent></Card>
        <Card><CardHeader className="pb-3"><CardTitle className="text-sm">Ajuste de prioridade operacional</CardTitle></CardHeader><CardContent><p className="mb-3 text-xs text-muted-foreground">Correções exigem justificativa e ficam registradas na trilha de auditoria. As prioridades são exemplos e precisam de protocolo validado.</p><div className="grid gap-2 sm:grid-cols-[180px_1fr_auto]"><select aria-label="Prioridade revisada" value={manualPriority} onChange={(e) => setManualPriority(e.target.value as Priority)} className="h-9 rounded-md border bg-background px-2 text-xs"><option value="P0">P0 · Crítico</option><option value="P1">P1 · Alta</option><option value="P2">P2 · Intermediária</option><option value="P3">P3 · Rotina</option><option value="NC">Não classificado</option></select><input value={justification} onChange={(e) => setJustification(e.target.value)} placeholder="Justificativa obrigatória" className="h-9 rounded-md border bg-background px-3 text-xs" /><Button size="sm" disabled={!justification.trim()} onClick={() => { actions.overridePriority(exam.id, manualPriority, justification.trim()); setJustification(""); }}>Registrar alteração</Button></div></CardContent></Card>
      </main>

      <aside className="space-y-4">
        <Card className="border-ai/30"><CardHeader className="pb-3"><CardTitle className="flex items-center gap-2 text-sm"><Activity className="h-4 w-4 text-ai" />Análise automatizada</CardTitle></CardHeader><CardContent className="space-y-4 text-xs">
          <div className="flex items-center justify-between"><span className="text-muted-foreground">Status</span>{exam.ai ? <span className="rounded bg-ok/10 px-2 py-1 font-medium text-ok">{exam.ai.analysis_status === "completed" ? "Concluída" : exam.ai.analysis_status === "failed" ? "Falha" : "Inconclusiva"}</span> : <span className="rounded bg-muted px-2 py-1">Pendente</span>}</div>
          <Info label="Versão do modelo" value={exam.ai?.model_version ?? NI} /><Info label="Processado em" value={exam.ai?.analyzed_at ? fmtDateTime(new Date(exam.ai.analyzed_at).getTime()) : NI} /><Info label="Qualidade do sinal" value={exam.ai?.signal_quality === "adequate" ? "Adequada" : exam.ai?.signal_quality === "limited" ? "Limitada" : exam.ai?.signal_quality === "poor" ? "Insuficiente" : NI} />
          <div><div className="mb-2 text-muted-foreground">Prioridade operacional sugerida</div><PriorityBadge p={exam.manualPriority?.priority ?? exam.decision?.priority ?? "NC"} /><div className="mt-2 text-[11px] text-muted-foreground">{exam.decision?.reason ?? "Aguardando resultado do modelo"}</div></div>
          <div><div className="mb-2 font-medium">Sinalizações retornadas</div>{exam.ai?.findings.length ? <div className="space-y-2">{exam.ai.findings.map((f) => <div key={f.code} className="rounded-md border p-2"><div className="font-medium">{f.label}</div><div className="mt-1 flex justify-between text-muted-foreground"><span>{f.code}</span><span>Score auxiliar: {(f.score * 100).toFixed(0)}%</span></div></div>)}</div> : <p className="text-muted-foreground">{exam.ai ? "Nenhuma sinalização retornada. Isso não significa que o exame seja normal." : "Sem resultado disponível."}</p>}</div>
          {exam.ai?.limitations?.length ? <div className="rounded-md bg-p1/10 p-2 text-[11px] text-p1"><div className="mb-1 flex items-center gap-1 font-semibold"><AlertTriangle className="h-3.5 w-3.5" />Limitações da análise</div>{exam.ai.limitations.map((text) => <div key={text}>• {text}</div>)}</div> : null}
          {!store.aiOnline && <div className="flex items-start gap-2 rounded-md border border-p1/30 bg-p1/10 p-2 text-[11px] text-p1"><WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />Serviço indisponível. Encaminhar para triagem humana conforme contingência institucional.</div>}
          {exam.ai?.rationale && <div><div className="mb-1 text-muted-foreground">Justificativa fornecida pelo modelo</div><p>{exam.ai.rationale}</p></div>}
          <div className="border-t pt-3 text-[10px] leading-relaxed text-muted-foreground">Resultado produzido por IA em ambiente de demonstração. Não é diagnóstico nem laudo. A ausência de achados não confirma normalidade; revisão médica independente é necessária.</div>
        </CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Clock3 className="h-4 w-4" />Rastreabilidade</CardTitle></CardHeader><CardContent><div className="mb-3 flex justify-between text-xs"><span className="text-muted-foreground">Tempo desde o recebimento</span><strong>{waiting}</strong></div><div className="max-h-72 space-y-3 overflow-auto">{[...exam.audit].reverse().map((ev, i) => <div key={`${ev.at}-${i}`} className="relative border-l pl-3"><span className="absolute -left-1 top-1 h-2 w-2 rounded-full bg-primary" /><div className="flex justify-between gap-2 text-[11px]"><span className="font-medium">{ev.action}</span><span className="font-mono text-muted-foreground">{fmtDateTime(ev.at)}</span></div><div className="mt-0.5 text-[10px] text-muted-foreground">{ev.actor}{ev.detail ? ` · ${ev.detail}` : ""}</div></div>)}</div></CardContent></Card>
      </aside>
    </div>
  </div>;
}

function Info({ label, value }: { label: string; value: string }) {
  return <div><div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div><div className="mt-0.5 wrap-break-word font-medium">{value}</div></div>;
}
