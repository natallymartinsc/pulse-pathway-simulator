import { useSyncExternalStore } from "react";
import { aiAdapter, type DemoHint } from "./ai-adapter";
import { classify, DEFAULT_CONFIG, type PriorityConfig } from "./priority-engine";
import { syntheticEcg } from "./signal";
import type { EcgSignal, Exam, Patient, Priority } from "./types";

export const CURRENT_USER = "Dra. Helena Duarte (demo)";
export const DOCTORS = ["Dra. Helena Duarte (demo)", "Dr. Rafael Moura (demo)", "Dra. Lívia Campos (demo)"];
export const UNITS = ["UPA Centro", "Hospital Norte", "UBS Vila Nova", "Pronto-Socorro Sul", "Clínica Leste"];

const FIRST = ["Ana", "Bruno", "Carla", "Diego", "Elisa", "Fábio", "Giovana", "Heitor", "Iara", "João", "Karen", "Lucas", "Marina", "Nilo", "Olívia", "Paulo", "Quitéria", "Renato", "Sofia", "Tiago"];
const LAST = ["Fictício", "Simulado", "Exemplo", "Teste", "Demo"];

interface State {
  exams: Exam[];
  patients: Patient[];
  aiOnline: boolean;
  simRunning: boolean;
  config: PriorityConfig;
  notifications: { id: string; examId: string; at: number; ack?: { by: string; at: number } }[];
  hints: Record<string, DemoHint["scenario"]>;
}

let state: State = { exams: [], patients: [], aiOnline: true, simRunning: true, config: DEFAULT_CONFIG, notifications: [], hints: {} };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (fn: (s: State) => State) => { state = fn(state); emit(); };

let seq = 180;
const rnd = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const scenario = (): DemoHint["scenario"] => {
  const r = Math.random();
  return r < 0.1 ? "critical" : r < 0.25 ? "high" : r < 0.45 ? "mid" : r < 0.88 ? "routine" : r < 0.95 ? "poor" : "fail";
};

function newPatient(): Patient {
  const age = 25 + Math.floor(Math.random() * 60);
  const d = new Date(); d.setFullYear(d.getFullYear() - age); d.setDate(Math.ceil(Math.random() * 27));
  return {
    id: `PAC-${String(10000 + Math.floor(Math.random() * 89999))}`,
    name: `${rnd(FIRST)} ${rnd(LAST)} ${rnd(LAST)}`,
    birthDate: d.toISOString().slice(0, 10),
    sex: Math.random() < 0.05 ? "Não informado" : Math.random() < 0.5 ? "F" : "M",
    history: Math.random() < 0.5 ? rnd(["Hipertensão (demo)", "Diabetes tipo 2 (demo)", "Tabagismo (demo)"]) : undefined,
  };
}

function makeExam(patient: Patient, receivedAt: number): Exam {
  const id = `ECG-${String(++seq).padStart(6, "0")}`;
  return {
    id, patientId: patient.id, unit: rnd(UNITS), performedAt: receivedAt - (2 + Math.random() * 8) * 60000, receivedAt,
    indication: Math.random() < 0.6 ? rnd(["Dor torácica", "Palpitações", "Pré-operatório", "Síncope", "Dispneia"]) : undefined,
    symptoms: Math.random() < 0.4 ? rnd(["Dor em aperto há 2h", "Tontura", "Cansaço aos esforços"]) : undefined,
    status: "recebido", audit: [{ at: receivedAt, actor: "sistema", action: "ECG recebido" }], demo: true,
  };
}

const patch = (id: string, fn: (e: Exam) => Exam) => set((s) => ({ ...s, exams: s.exams.map((e) => (e.id === id ? fn(e) : e)) }));
const log = (e: Exam, actor: string, action: string, detail?: string): Exam => ({ ...e, audit: [...e.audit, { at: Date.now(), actor, action, detail }] });

async function runPipeline(id: string, instant = false) {
  const wait = (ms: number) => (instant ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)));
  patch(id, (e) => log({ ...e, status: "validando" }, "sistema", "Validação de dados iniciada", "integridade, fs, derivações, duração"));
  await wait(1500);
  patch(id, (e) => log({ ...e, status: "aguardando_ia" }, "sistema", "Dados válidos: 12 derivações, 500 Hz, 10 s", "enviado ao serviço de inferência"));
  await wait(2500);
  aiAdapter.online = state.aiOnline;
  const result = await aiAdapter.analyze({ id }, { scenario: state.hints[id] ?? "routine" });
  const decision = classify(result, state.config);
  const contingency = result.analysis_status === "failed";
  patch(id, (e) => {
    let n = log({ ...e, ai: result, decision, status: contingency ? "contingencia" : "aguardando_laudo", flashAt: Date.now() }, "ia", `Análise ${result.analysis_status}`, result.model_version);
    n = log(n, "motor-regras", `Prioridade ${decision.priority}`, `${decision.rulesVersion}: ${decision.reason}`);
    return n;
  });
  if (decision.priority === "P0") set((s) => ({ ...s, notifications: [{ id: `N-${id}`, examId: id, at: Date.now() }, ...s.notifications] }));
}

export function receiveExam(sc?: DemoHint["scenario"], instant = false) {
  const p = newPatient();
  const e = makeExam(p, Date.now());
  set((s) => ({ ...s, patients: [...s.patients, p], exams: [...s.exams, e], hints: { ...s.hints, [e.id]: sc ?? scenario() } }));
  void runPipeline(e.id, instant);
  return e.id;
}

let started = false;
export function initDemo() {
  if (started) return;
  started = true;
  const now = Date.now();
  const patients: Patient[] = [];
  const exams: Exam[] = [];
  const hints: State["hints"] = {};
  for (let i = 0; i < 34; i++) {
    const p = newPatient(); patients.push(p);
    const e = makeExam(p, now - Math.random() * 9 * 3600000);
    hints[e.id] = i < 3 ? "critical" : scenario();
    exams.push(e);
  }
  state = { ...state, patients, exams, hints };
  // process seeded exams synchronously-ish
  exams.forEach((e) => void runPipeline(e.id, true).then(() => {
    const done = Math.random() < 0.45 && hints[e.id] !== "critical";
    if (done) patch(e.id, (x) => ({ ...x, status: "assinado", assignedTo: rnd(DOCTORS), reportedAt: x.receivedAt + (8 + Math.random() * 90) * 60000, flashAt: undefined, report: { text: "Laudo de demonstração.", draft: false, finalizedAt: Date.now(), signedAt: Date.now(), by: rnd(DOCTORS) } }));
    else if (Math.random() < 0.15) patch(e.id, (x) => ({ ...x, status: "em_laudo", assignedTo: DOCTORS[1], flashAt: undefined }));
    else patch(e.id, (x) => ({ ...x, flashAt: undefined }));
  }));
  // one previous exam for a patient to show longitudinal history
  const p0 = patients[0];
  const prev = makeExam(p0, now - 40 * 86400000);
  prev.status = "assinado"; prev.reportedAt = prev.receivedAt + 3600000; prev.assignedTo = DOCTORS[2];
  prev.report = { text: "Laudo anterior de demonstração.", draft: false, signedAt: prev.reportedAt, by: DOCTORS[2] };
  state.exams.push(prev); hints[prev.id] = "routine";
  emit();
  setInterval(() => { if (state.simRunning) receiveExam(); }, 15000);
}

// ---- actions
export const actions = {
  toggleSim: () => set((s) => ({ ...s, simRunning: !s.simRunning })),
  toggleAi: () => set((s) => ({ ...s, aiOnline: !s.aiOnline })),
  receive: (sc?: DemoHint["scenario"]) => receiveExam(sc),
  ack: (nid: string) => set((s) => ({ ...s, notifications: s.notifications.map((n) => (n.id === nid ? { ...n, ack: { by: CURRENT_USER, at: Date.now() } } : n)) })),
  assume: (id: string) => patch(id, (e) => (e.assignedTo && e.assignedTo !== CURRENT_USER ? e : log({ ...e, assignedTo: CURRENT_USER, status: "em_laudo" }, CURRENT_USER, "Exame assumido para laudo"))),
  release: (id: string) => patch(id, (e) => log({ ...e, assignedTo: undefined, status: e.ai ? "aguardando_laudo" : "contingencia" }, CURRENT_USER, "Exame liberado")),
  overridePriority: (id: string, priority: Priority, justification: string) =>
    patch(id, (e) => log({ ...e, manualPriority: { priority, justification, by: CURRENT_USER, at: Date.now() }, flashAt: Date.now() }, CURRENT_USER, `Prioridade alterada manualmente para ${priority}`, justification)),
  saveDraft: (id: string, text: string) => patch(id, (e) => log({ ...e, report: { text, draft: true, by: CURRENT_USER } }, CURRENT_USER, "Rascunho salvo")),
  finalize: (id: string, text: string) => patch(id, (e) => log({ ...e, status: "laudado", reportedAt: Date.now(), report: { text, draft: false, finalizedAt: Date.now(), by: CURRENT_USER } }, CURRENT_USER, "Laudo finalizado")),
  sign: (id: string) => patch(id, (e) => log({ ...e, status: "assinado", report: e.report && { ...e.report, signedAt: Date.now() } }, CURRENT_USER, "Laudo assinado (simulado)", "assinatura digital real pendente de implementação")),
  setSla: (p: Priority, min: number) => set((s) => ({ ...s, config: { ...s.config, version: bump(s.config.version), slaMinutes: { ...s.config.slaMinutes, [p]: min } } })),
  setRuleThreshold: (idx: number, minScore: number) => set((s) => ({ ...s, config: { ...s.config, version: bump(s.config.version), rules: s.config.rules.map((r, i) => (i === idx ? { ...r, minScore } : r)) } })),
  setRulePriority: (idx: number, priority: Priority) => set((s) => ({ ...s, config: { ...s.config, version: bump(s.config.version), rules: s.config.rules.map((r, i) => (i === idx ? { ...r, priority } : r)) } })),
};
const bump = (v: string) => v.replace(/(\d+)$/, (m) => String(+m + 1));

const sub = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export function useEcgStore(): State {
  return useSyncExternalStore(sub, () => state, () => state);
}
export type { State as EcgState };

const signalCache = new Map<string, EcgSignal>();
export function getSignal(id: string): EcgSignal {
  let s = signalCache.get(id);
  if (!s) {
    const seed = [...id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
    const sc = state.hints[id];
    s = syntheticEcg(seed, { stElevation: sc === "critical" ? 0.25 : 0, hr: sc === "high" ? 125 : undefined, noisy: sc === "poor" || Math.random() < 0.2 });
    signalCache.set(id, s);
  }
  return s;
}

export const patientOf = (s: State, e: Exam) => s.patients.find((p) => p.id === e.patientId);
export const ageOf = (birth: string) => Math.floor((Date.now() - new Date(birth).getTime()) / (365.25 * 86400000));
