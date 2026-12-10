import type { AiAnalysisResult, Exam, Priority, PriorityDecision } from "./types";

/**
 * Versioned, configurable priority rules. Independent from the inference service.
 * Mappings are placeholders until defined by validated clinical protocols.
 */
export interface PriorityRule {
  findingCode: string;
  minScore: number;
  priority: Priority;
}

export interface PriorityConfig {
  version: string;
  rules: PriorityRule[];
  slaMinutes: Record<Priority, number>;
  /** Escalate one level once wait exceeds this fraction of the SLA (anti-starvation). */
  agingFactor: number;
}

export const DEFAULT_CONFIG: PriorityConfig = {
  version: "rules-demo-1.0.0",
  rules: [
    { findingCode: "STE_SUSPECT", minScore: 0.7, priority: "P0" },
    { findingCode: "VT_SUSPECT", minScore: 0.7, priority: "P0" },
    { findingCode: "AVB3_SUSPECT", minScore: 0.7, priority: "P0" },
    { findingCode: "AF_RVR_SUSPECT", minScore: 0.6, priority: "P1" },
    { findingCode: "LBBB_NEW_SUSPECT", minScore: 0.6, priority: "P1" },
    { findingCode: "LONG_QT_SUSPECT", minScore: 0.6, priority: "P1" },
    { findingCode: "AF_SUSPECT", minScore: 0.5, priority: "P2" },
    { findingCode: "LVH_SUSPECT", minScore: 0.5, priority: "P2" },
    { findingCode: "RBBB_SUSPECT", minScore: 0.5, priority: "P3" },
  ],
  slaMinutes: { P0: 10, P1: 30, P2: 120, P3: 480, NC: 60 },
  agingFactor: 1,
};

const ORDER: Priority[] = ["P0", "P1", "P2", "P3", "NC"];
export const priorityRank = (p: Priority) => ORDER.indexOf(p);

export function classify(ai: AiAnalysisResult | undefined, cfg: PriorityConfig = DEFAULT_CONFIG): PriorityDecision {
  const base = { rulesVersion: cfg.version };
  if (!ai) return { ...base, priority: "NC", reason: "Sem análise automatizada", slaMinutes: cfg.slaMinutes.NC };
  if (ai.analysis_status !== "completed")
    return { ...base, priority: "NC", reason: "Análise falhou ou inconclusiva — triagem humana", slaMinutes: cfg.slaMinutes.NC };
  if (ai.signal_quality === "poor")
    return { ...base, priority: "NC", reason: "Qualidade de sinal insuficiente", slaMinutes: cfg.slaMinutes.NC };

  let best: { p: Priority; why: string } | null = null;
  for (const f of ai.findings) {
    for (const r of cfg.rules) {
      if (r.findingCode === f.code && f.score >= r.minScore) {
        if (!best || priorityRank(r.priority) < priorityRank(best.p)) best = { p: r.priority, why: `${f.label} (score ${f.score.toFixed(2)} ≥ ${r.minScore})` };
      }
    }
  }
  // Absence of findings never means "normal": it routes to routine review.
  const p = best?.p ?? "P3";
  return { ...base, priority: p, reason: best?.why ?? "Nenhuma regra prioritária acionada (não implica exame normal)", slaMinutes: cfg.slaMinutes[p] };
}

/** Campos mínimos para priorizar: serve tanto para o tipo de domínio quanto para o DTO da API. */
export type Prioritizable = Pick<Exam, "receivedAt" | "status" | "decision"> & { manualPriority?: { priority: Priority } };

export function basePriority(exam: Prioritizable): Priority {
  return exam.manualPriority?.priority ?? exam.decision?.priority ?? "NC";
}

/** Effective priority including aging escalation (never escalates P0, never below P1 from aging). */
export function effectivePriority(exam: Prioritizable, now: number, cfg: PriorityConfig = DEFAULT_CONFIG): { priority: Priority; escalated: boolean } {
  const p = basePriority(exam);
  const waitMin = (now - exam.receivedAt) / 60000;
  const sla = cfg.slaMinutes[p];
  if (p !== "P0" && p !== "P1" && waitMin > sla * cfg.agingFactor) {
    const up = p === "NC" ? "P1" : ORDER[priorityRank(p) - 1];
    return { priority: up, escalated: true };
  }
  return { priority: p, escalated: false };
}

const OPEN: Exam["status"][] = ["recebido", "validando", "aguardando_ia", "contingencia", "aguardando_laudo", "em_laudo"];
export const isOpen = (e: Pick<Exam, "status">) => OPEN.includes(e.status);

/** Queue order: exams in reporting stay pinned with their doctor; then priority, SLA consumption, arrival. */
export function sortQueue<T extends Prioritizable>(exams: T[], now: number, cfg: PriorityConfig = DEFAULT_CONFIG): T[] {
  return exams.filter(isOpen).sort((a, b) => {
    const pa = priorityRank(effectivePriority(a, now, cfg).priority);
    const pb = priorityRank(effectivePriority(b, now, cfg).priority);
    if (pa !== pb) return pa - pb;
    const sa = (now - a.receivedAt) / (cfg.slaMinutes[basePriority(a)] * 60000);
    const sb = (now - b.receivedAt) / (cfg.slaMinutes[basePriority(b)] * 60000);
    if (sa !== sb) return sb - sa;
    return a.receivedAt - b.receivedAt;
  });
}
