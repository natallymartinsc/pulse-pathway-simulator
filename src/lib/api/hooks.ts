import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { PriorityConfig } from "@shared/ecg/priority-engine";
import type { Priority } from "@shared/ecg/types";
import { ApiError, apiFetch } from "./client";
import type { CentralSnapshot, ExamDetail } from "@shared/api/types";

/** Dados da central (fila, dashboard, pacientes...). Atualiza sozinho a cada 10 s. */
export function useCentral() {
  return useQuery({
    queryKey: ["central"],
    queryFn: () => apiFetch<CentralSnapshot>("/central"),
    refetchInterval: 10_000,
  });
}

export function useExamDetail(id: string) {
  return useQuery({
    queryKey: ["exam", id],
    queryFn: () => apiFetch<ExamDetail>(`/exams/${encodeURIComponent(id)}`),
    retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
  });
}

export interface Metrics {
  total: number;
  completed: number;
  avgWaitMs: number;
  queueLength: number;
  aiAnalyzed: number;
  aiFailures: number;
  poorSignal: number;
  divergence: number;
  byPriority: { priority: Priority; open: number; completed: number; avgWaitMinutes: number }[];
  daily: { day: number; received: number; completed: number }[];
}

export const useMetrics = () => useQuery({ queryKey: ["metrics"], queryFn: () => apiFetch<Metrics>("/metrics"), refetchInterval: 30_000 });

/** Mensagem amigável para cada tipo de recusa do backend. */
export function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message;
  return "Não foi possível concluir a ação.";
}

/** Ação sobre um exame: chama a API, avisa o resultado e recarrega os dados afetados. */
function useExamAction<V>(request: (vars: V) => Promise<unknown>, success: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: () => toast.success(success),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => qc.invalidateQueries(),
  });
}

export const useExamActions = (id: string) => {
  const path = `/exams/${encodeURIComponent(id)}`;
  return {
    assume: useExamAction(() => apiFetch(`${path}/assume`, { method: "POST" }), "Exame assumido."),
    release: useExamAction(() => apiFetch(`${path}/release`, { method: "POST" }), "Exame liberado."),
    saveDraft: useExamAction((text: string) => apiFetch(`${path}/report`, { method: "PUT", body: { text } }), "Rascunho salvo."),
    finalize: useExamAction((text: string) => apiFetch(`${path}/finalize`, { method: "POST", body: { text } }), "Laudo finalizado."),
    sign: useExamAction(() => apiFetch(`${path}/sign`, { method: "POST" }), "Laudo assinado (simulado)."),
    priority: useExamAction((v: { priority: Priority; justification: string }) => apiFetch(`${path}/priority`, { method: "POST", body: v }), "Prioridade registrada."),
  };
};

export function useAck() {
  return useExamAction((id: string) => apiFetch(`/exams/${encodeURIComponent(id)}/ack`, { method: "POST" }), "Ciência registrada.");
}

export function useSaveSettings() {
  return useExamAction(
    (config: PriorityConfig) =>
      apiFetch("/settings", {
        method: "PUT",
        // Enviamos só os campos editáveis: o backend recusa qualquer outro (schema strict).
        body: { slaMinutes: config.slaMinutes, rules: config.rules.map((r) => ({ minScore: r.minScore, priority: r.priority })) },
      }),
    "Configurações salvas.",
  );
}

export function useSetAiOnline() {
  return useExamAction((aiOnline: boolean) => apiFetch("/settings/ai", { method: "PUT", body: { aiOnline } }), "Estado do serviço de IA atualizado.");
}

export function useSimulateArrival() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<{ id: string; code: string }>("/demo/exams", { method: "POST", body: {} }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["central"] }),
  });
}
