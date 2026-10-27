// Domain contracts. The AI model, the priority engine and the UI are kept separate.

export type Priority = "P0" | "P1" | "P2" | "P3" | "NC";
export type Sex = "F" | "M" | "Não informado";

export type ExamStatus =
  | "recebido"
  | "validando"
  | "aguardando_ia"
  | "contingencia"
  | "aguardando_laudo"
  | "em_laudo"
  | "laudado"
  | "assinado";

export type SignalQuality = "adequate" | "limited" | "poor";

export interface Patient {
  id: string;
  name: string;
  birthDate: string; // ISO date
  sex: Sex;
  history?: string;
}

export interface AiFinding {
  code: string;
  label: string;
  score: number; // 0..1, model output — never a diagnosis
}

/** Contract returned by the inference service (POST /api/v1/ecg/analyze). */
export interface AiAnalysisResult {
  exam_id: string;
  analysis_status: "completed" | "failed" | "inconclusive";
  model_version: string;
  signal_quality: SignalQuality;
  findings: AiFinding[];
  analyzed_at: string;
  limitations?: string[];
  rationale?: string; // only if the model provides it
}

export interface PriorityDecision {
  priority: Priority;
  rulesVersion: string;
  reason: string;
  slaMinutes: number;
}

export interface AuditEvent {
  at: number;
  actor: string;
  action: string;
  detail?: string;
}

export interface EcgSignal {
  sampleRate: number; // Hz
  durationSec: number;
  leads: Record<string, Float32Array>; // mV
  artifacts: { lead: string; startSec: number; endSec: number }[];
  synthetic: boolean;
}

export interface Exam {
  id: string;
  patientId: string;
  unit: string;
  performedAt: number;
  receivedAt: number;
  indication?: string;
  symptoms?: string;
  status: ExamStatus;
  ai?: AiAnalysisResult;
  decision?: PriorityDecision;
  manualPriority?: { priority: Priority; justification: string; by: string; at: number };
  assignedTo?: string;
  report?: { text: string; draft: boolean; finalizedAt?: number; signedAt?: number; by?: string };
  reportedAt?: number;
  audit: AuditEvent[];
  demo: true;
  flashAt?: number;
}
