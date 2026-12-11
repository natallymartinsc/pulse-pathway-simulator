import type { PriorityConfig } from "@shared/ecg/priority-engine";
import type { AiAnalysisResult, ExamStatus, Priority, PriorityDecision } from "@shared/ecg/types";

/** Contratos da API compartilhados entre backend e frontend (datas em epoch ms). */

export interface ExamDTO {
  id: string;
  code: string;
  patientId: string;
  unit: string;
  performedAt: number;
  receivedAt: number;
  indication?: string;
  symptoms?: string;
  status: ExamStatus;
  scenario: string;
  ai?: AiAnalysisResult;
  decision?: PriorityDecision;
  manualPriority?: { priority: Priority; justification: string; byName: string; at: number };
  assignedTo?: string;
  assignedToName?: string;
  report?: { text: string; draft: boolean; finalizedAt?: number; signedAt?: number };
  reportedAt?: number;
  criticalAck?: { byName: string; at: number };
}

export interface PatientDTO {
  id: string;
  code: string;
  name: string;
  birthDate: string;
  sex: "F" | "M" | "Não informado";
  history?: string;
}

export interface AuditEventDTO {
  at: number;
  actor: string;
  action: string;
  detail?: string;
}

/** Visão da central: tudo que as telas operacionais precisam, já filtrado pela organização do usuário. */
export interface CentralSnapshot {
  exams: ExamDTO[];
  patients: PatientDTO[];
  config: PriorityConfig;
  aiOnline: boolean;
}

export interface ExamDetail {
  exam: ExamDTO;
  patient: PatientDTO;
  history: ExamDTO[];
  audit: AuditEventDTO[];
  aiOnline: boolean;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: "DOCTOR" | "MANAGER" | "ADMIN";
  organizationId: string;
  permissions: string[];
}

export interface ManagedUser {
  id: string;
  name: string;
  email: string;
  role: PublicUser["role"];
  status: "active" | "disabled";
  createdAt: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown; requestId?: string };
}
