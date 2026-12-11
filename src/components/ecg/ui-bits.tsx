import { useEffect, useState } from "react";
import { FlaskConical, TrendingUp } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ExamStatus, Priority } from "@shared/ecg/types";

export const PRIORITY_LABEL: Record<Priority, string> = { P0: "Crítico", P1: "Alta", P2: "Intermediária", P3: "Rotina", NC: "Não classificado" };
const PRIORITY_CLS: Record<Priority, string> = {
  P0: "bg-p0 text-primary-foreground border-p0",
  P1: "bg-p1 text-primary-foreground border-p1",
  P2: "bg-p2 text-foreground border-p2",
  P3: "bg-p3/15 text-p3 border-p3/40",
  NC: "bg-pu/15 text-muted-foreground border-pu/40",
};
export const PRIORITY_FILL: Record<Priority, string> = { P0: "var(--p0)", P1: "var(--p1)", P2: "var(--p2)", P3: "var(--p3)", NC: "var(--pu)" };

export function PriorityBadge({ p, escalated, compact }: { p: Priority; escalated?: boolean; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap", PRIORITY_CLS[p])} title={escalated ? "Escalonado por tempo de espera" : undefined}>
      {p === "NC" ? "N/C" : p}
      {!compact && <span className="font-sans font-medium">{PRIORITY_LABEL[p]}</span>}
      {escalated && <TrendingUp className="h-3 w-3" />}
    </span>
  );
}

export const STATUS_LABEL: Record<ExamStatus, string> = {
  recebido: "Recebido", validando: "Validando", aguardando_ia: "Aguardando IA", contingencia: "Contingência (triagem humana)",
  aguardando_laudo: "Aguardando laudo", em_laudo: "Em laudo", laudado: "Laudado", assinado: "Assinado",
};
export function StatusBadge({ s }: { s: ExamStatus }) {
  const cls = s === "contingencia" ? "text-p1 bg-p1/10" : s === "em_laudo" ? "text-ai bg-ai/10" : s === "assinado" || s === "laudado" ? "text-ok bg-ok/10" : "text-muted-foreground bg-muted";
  return <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap", cls)}>{STATUS_LABEL[s]}</span>;
}

export function DemoBadge({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-demo px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-demo-foreground", className)}>
      <FlaskConical className="h-3 w-3" /> Demonstração
    </span>
  );
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

export const fmtTime = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
export const fmtDateTime = (t: number) => new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export function fmtWait(ms: number) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}`;
}
export const NI = "Não informado";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="flex items-center gap-2"><h1 className="text-2xl font-semibold tracking-tight">{title}</h1><DemoBadge /></div>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: Priority | "ok" }) {
  const bar = tone ? (tone === "ok" ? "var(--ok)" : PRIORITY_FILL[tone]) : "var(--border)";
  return (
    <div className="relative overflow-hidden rounded-lg border bg-card p-4">
      <div className="absolute inset-y-0 left-0 w-1" style={{ background: bar }} />
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-2 font-mono text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
