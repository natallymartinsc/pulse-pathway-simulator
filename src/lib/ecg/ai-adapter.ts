import type { AiAnalysisResult, Exam } from "./types";

/**
 * Adapter contract for the inference service. Swap DemoAiAdapter for an
 * HttpAiAdapter that calls POST /api/v1/ecg/analyze without touching the UI.
 */
export interface AiAdapter {
  name: string;
  analyze(exam: Pick<Exam, "id">, hint?: DemoHint): Promise<AiAnalysisResult>;
}

export type DemoHint = { scenario: "critical" | "high" | "mid" | "routine" | "poor" | "fail" };

const CATALOG = {
  critical: [["STE_SUSPECT", "Supradesnivelamento de ST suspeito"], ["VT_SUSPECT", "Taquicardia ventricular suspeita"], ["AVB3_SUSPECT", "BAV de 3º grau suspeito"]],
  high: [["AF_RVR_SUSPECT", "FA com resposta ventricular elevada suspeita"], ["LBBB_NEW_SUSPECT", "BRE suspeito"], ["LONG_QT_SUSPECT", "QT prolongado suspeito"]],
  mid: [["AF_SUSPECT", "Fibrilação atrial suspeita"], ["LVH_SUSPECT", "Sobrecarga ventricular esquerda suspeita"]],
  routine: [["RBBB_SUSPECT", "BRD suspeito"]],
} as const;

export const MODEL_VERSION = "ecg-model-dev-0.4 (demo)";

export class DemoAiAdapter implements AiAdapter {
  name = "Demonstração (simulado)";
  online = true;
  async analyze(exam: Pick<Exam, "id">, hint: DemoHint = { scenario: "routine" }): Promise<AiAnalysisResult> {
    const now = new Date().toISOString();
    const base = { exam_id: exam.id, model_version: MODEL_VERSION, analyzed_at: now };
    if (!this.online || hint.scenario === "fail")
      return { ...base, analysis_status: "failed", signal_quality: "adequate", findings: [], limitations: ["Serviço de inferência indisponível ou resposta inconsistente"] };
    if (hint.scenario === "poor")
      return { ...base, analysis_status: "inconclusive", signal_quality: "poor", findings: [], limitations: ["Artefato significativo em derivações", "Análise não confiável"] };
    const list = CATALOG[hint.scenario];
    const pick = list[Math.floor(Math.random() * list.length)];
    const score = hint.scenario === "routine" ? 0.55 + Math.random() * 0.3 : 0.72 + Math.random() * 0.25;
    const findings = Math.random() < 0.15 && hint.scenario === "routine" ? [] : [{ code: pick[0], label: pick[1], score: +score.toFixed(2) }];
    return {
      ...base, analysis_status: "completed", signal_quality: Math.random() < 0.2 ? "limited" : "adequate", findings,
      limitations: ["Resultado auxiliar — não constitui laudo", "Modelo em treinamento, sem validação clínica"],
    };
  }
}

export const aiAdapter = new DemoAiAdapter();
