import { and, desc, eq, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";
import type { AuditEventDTO, ExamDTO, PatientDTO } from "@shared/api/types";
import { DemoAiAdapter, type DemoHint } from "@shared/ecg/ai-adapter";
import { classify } from "@shared/ecg/priority-engine";
import type { Priority } from "@shared/ecg/types";
import type { Db } from "../../db/client";
import { auditLogs, exams, orgSettings, patients, users } from "../../db/schema";
import { audit } from "../../lib/audit";
import { AppError, Conflict, Forbidden, NotFound } from "../../lib/errors";
import type { AuthUser } from "../../types";

type ExamRow = typeof exams.$inferSelect;
type PatientRow = typeof patients.$inferSelect;

const ms = (d: Date | null | undefined) => (d ? d.getTime() : undefined);
const iso = (s: string | undefined) => (s ? new Date(s).getTime() : undefined);

export function toExamDTO(e: ExamRow, names: Map<string, string>): ExamDTO {
  return {
    id: e.id,
    code: e.code,
    patientId: e.patientId,
    unit: e.unit,
    performedAt: e.performedAt.getTime(),
    receivedAt: e.receivedAt.getTime(),
    indication: e.indication ?? undefined,
    symptoms: e.symptoms ?? undefined,
    status: e.status,
    scenario: e.scenario,
    ai: e.ai ?? undefined,
    decision: e.decision ?? undefined,
    manualPriority: e.manualPriority ? { priority: e.manualPriority.priority, justification: e.manualPriority.justification, byName: e.manualPriority.byName, at: iso(e.manualPriority.at)! } : undefined,
    assignedTo: e.assignedTo ?? undefined,
    assignedToName: e.assignedTo ? names.get(e.assignedTo) : undefined,
    report: e.report ? { text: e.report.text, draft: e.report.draft, finalizedAt: iso(e.report.finalizedAt), signedAt: iso(e.report.signedAt) } : undefined,
    reportedAt: ms(e.reportedAt),
    criticalAck: e.criticalAck ? { byName: e.criticalAck.byName, at: iso(e.criticalAck.at)! } : undefined,
  };
}

export const toPatientDTO = (p: PatientRow): PatientDTO => ({
  id: p.id, code: p.code, name: p.name, birthDate: p.birthDate, sex: p.sex as PatientDTO["sex"], history: p.history ?? undefined,
});

/** Filtro de escopo do tenant. TODA consulta a exames começa por aqui. */
const inOrg = (auth: AuthUser): SQL => eq(exams.organizationId, auth.organizationId);

async function userNames(db: Db, organizationId: string) {
  const rows = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.organizationId, organizationId));
  return new Map(rows.map((r) => [r.id, r.name]));
}

export async function getOrgSettings(db: Db, organizationId: string) {
  const [s] = await db.select().from(orgSettings).where(eq(orgSettings.organizationId, organizationId)).limit(1);
  if (!s) throw new AppError(500, "SETTINGS_MISSING", "Configuração da organização ausente.");
  return s;
}

/**
 * Listagem: o filtro de organização fica NO WHERE da consulta.
 * Filtrar depois, em memória ("busca tudo e remove o que não é dele"), é frágil:
 * basta um esquecimento para vazar dados de outra organização numa listagem.
 */
export async function listCentral(db: Db, auth: AuthUser) {
  const [examRows, patientRows, names, settings] = await Promise.all([
    db.select().from(exams).where(inOrg(auth)).orderBy(desc(exams.receivedAt)),
    db.select().from(patients).where(eq(patients.organizationId, auth.organizationId)),
    userNames(db, auth.organizationId),
    getOrgSettings(db, auth.organizationId),
  ]);
  return {
    exams: examRows.map((e) => toExamDTO(e, names)),
    patients: patientRows.map(toPatientDTO),
    config: settings.config,
    aiOnline: settings.aiOnline,
  };
}

/** Policy de leitura: o exame só "existe" para quem é da mesma organização. */
export async function findExamInScope(db: Db, auth: AuthUser, examId: string): Promise<ExamRow | null> {
  const [row] = await db.select().from(exams).where(and(eq(exams.id, examId), inOrg(auth))).limit(1);
  return row ?? null;
}

export async function getExamDetail(db: Db, auth: AuthUser, exam: ExamRow) {
  const [patientRows, history, events, names, settings] = await Promise.all([
    db.select().from(patients).where(and(eq(patients.id, exam.patientId), eq(patients.organizationId, auth.organizationId))).limit(1),
    db.select().from(exams).where(and(inOrg(auth), eq(exams.patientId, exam.patientId), ne(exams.id, exam.id), inArray(exams.status, ["laudado", "assinado"]))).orderBy(desc(exams.performedAt)),
    db.select().from(auditLogs).where(and(eq(auditLogs.targetType, "exam"), eq(auditLogs.targetId, exam.id), eq(auditLogs.organizationId, auth.organizationId))).orderBy(auditLogs.at),
    userNames(db, auth.organizationId),
    getOrgSettings(db, auth.organizationId),
  ]);
  const audit: AuditEventDTO[] = events.map((e) => ({ at: e.at.getTime(), actor: e.actorName, action: e.action, detail: e.detail ?? undefined }));
  return { exam: toExamDTO(exam, names), patient: toPatientDTO(patientRows[0]), history: history.map((h) => toExamDTO(h, names)), audit, aiOnline: settings.aiOnline };
}

/**
 * Quando um UPDATE condicional não altera nenhuma linha, explicamos o porquê
 * SEM vazar informação de outro escopo:
 * - fora da organização => 404 (nem confirmamos que existe);
 * - de outro médico => 403 (o usuário já VÊ o exame na fila; não há o que esconder);
 * - estado incompatível => 409.
 */
async function explainNoChange(db: Db, auth: AuthUser, examId: string, ownershipRequired: boolean): Promise<never> {
  const exam = await findExamInScope(db, auth, examId);
  if (!exam) throw NotFound();
  if (ownershipRequired && exam.assignedTo !== auth.id) throw Forbidden("Este exame está atribuído a outro profissional.");
  throw Conflict("A ação não é permitida no estado atual do exame.");
}

const logExam = (db: Db, auth: AuthUser, examId: string, action: string, detail?: string, ip?: string) =>
  audit(db, { organizationId: auth.organizationId, actorId: auth.id, actorName: auth.name, action, targetType: "exam", targetId: examId, detail, ip });

/** Assumir: só se ninguém assumiu ainda. O WHERE garante isso mesmo com dois médicos clicando juntos. */
export async function assume(db: Db, auth: AuthUser, examId: string, ip: string) {
  const [row] = await db.update(exams)
    .set({ assignedTo: auth.id, status: "em_laudo", updatedAt: sql`now()` })
    .where(and(eq(exams.id, examId), inOrg(auth), isNull(exams.assignedTo), inArray(exams.status, ["aguardando_laudo", "contingencia"])))
    .returning({ id: exams.id });
  if (!row) await explainNoChange(db, auth, examId, false);
  await logExam(db, auth, examId, "Exame assumido para laudo", undefined, ip);
}

/** Liberar: o dono libera o próprio exame; quem tem exams:reassign (gestão) libera qualquer um da organização. */
export async function release(db: Db, auth: AuthUser, examId: string, ip: string) {
  const canReassign = auth.permissions.has("exams:reassign");
  const conditions = [eq(exams.id, examId), inOrg(auth), eq(exams.status, "em_laudo")];
  if (!canReassign) conditions.push(eq(exams.assignedTo, auth.id)); // ownership no próprio UPDATE
  const [row] = await db.update(exams)
    .set({ assignedTo: null, status: sql`CASE WHEN ${exams.ai} IS NULL OR ${exams.ai}->>'analysis_status' = 'failed' THEN 'contingencia'::exam_status ELSE 'aguardando_laudo'::exam_status END`, updatedAt: sql`now()` })
    .where(and(...conditions))
    .returning({ id: exams.id });
  if (!row) await explainNoChange(db, auth, examId, !canReassign);
  await logExam(db, auth, examId, "Exame liberado", undefined, ip);
}

/**
 * Laudo (rascunho/finalização/assinatura): exige ser o DONO do exame.
 * A condição `assigned_to = <usuário autenticado>` está no WHERE do UPDATE:
 * não existe janela entre "conferir o dono" e "gravar" (sem TOCTOU), e o id do
 * dono vem do token verificado, nunca do body.
 */
export async function saveReport(db: Db, auth: AuthUser, examId: string, text: string, finalize: boolean, ip: string) {
  const now = new Date().toISOString();
  const [row] = await db.update(exams)
    .set({
      report: { text, draft: !finalize, ...(finalize ? { finalizedAt: now } : {}) },
      ...(finalize ? { status: "laudado" as const, reportedAt: new Date() } : {}),
      updatedAt: sql`now()`,
    })
    .where(and(eq(exams.id, examId), inOrg(auth), eq(exams.assignedTo, auth.id), eq(exams.status, "em_laudo")))
    .returning({ id: exams.id });
  if (!row) await explainNoChange(db, auth, examId, true);
  await logExam(db, auth, examId, finalize ? "Laudo finalizado" : "Rascunho salvo", undefined, ip);
}

export async function sign(db: Db, auth: AuthUser, examId: string, ip: string) {
  const [row] = await db.update(exams)
    .set({ status: "assinado", report: sql`jsonb_set(${exams.report}, '{signedAt}', to_jsonb(${new Date().toISOString()}::text))`, updatedAt: sql`now()` })
    .where(and(eq(exams.id, examId), inOrg(auth), eq(exams.assignedTo, auth.id), eq(exams.status, "laudado")))
    .returning({ id: exams.id });
  if (!row) await explainNoChange(db, auth, examId, true);
  await logExam(db, auth, examId, "Laudo assinado (simulado)", "assinatura digital real pendente de implementação", ip);
}

export async function overridePriority(db: Db, auth: AuthUser, examId: string, priority: Priority, justification: string, ip: string) {
  const [row] = await db.update(exams)
    .set({ manualPriority: { priority, justification, by: auth.id, byName: auth.name, at: new Date().toISOString() }, updatedAt: sql`now()` })
    .where(and(eq(exams.id, examId), inOrg(auth), inArray(exams.status, ["recebido", "validando", "aguardando_ia", "contingencia", "aguardando_laudo", "em_laudo"])))
    .returning({ id: exams.id });
  if (!row) await explainNoChange(db, auth, examId, false);
  await logExam(db, auth, examId, `Prioridade alterada manualmente para ${priority}`, justification, ip);
}

export async function acknowledgeCritical(db: Db, auth: AuthUser, examId: string, ip: string) {
  const [row] = await db.update(exams)
    .set({ criticalAck: { by: auth.id, byName: auth.name, at: new Date().toISOString() } })
    .where(and(eq(exams.id, examId), inOrg(auth), isNull(exams.criticalAck)))
    .returning({ id: exams.id });
  if (!row) await explainNoChange(db, auth, examId, false);
  await logExam(db, auth, examId, "Ciência de alerta crítico confirmada", undefined, ip);
}

// ---------- Demonstração: chegada de um ECG sintético ----------

const FIRST = ["Ana", "Bruno", "Carla", "Diego", "Elisa", "Fábio", "Giovana", "Heitor", "Iara", "João", "Karen", "Lucas", "Marina", "Nilo", "Olívia", "Paulo", "Renato", "Sofia", "Tiago"];
const LAST = ["Fictício", "Simulado", "Exemplo", "Teste", "Demo"];
const UNITS = ["UPA Centro", "Hospital Norte", "UBS Vila Nova", "Pronto-Socorro Sul", "Clínica Leste"];
const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];

export function randomScenario(): DemoHint["scenario"] {
  const r = Math.random();
  return r < 0.1 ? "critical" : r < 0.25 ? "high" : r < 0.45 ? "mid" : r < 0.88 ? "routine" : r < 0.95 ? "poor" : "fail";
}

/**
 * Simula a chegada de um exame: cria paciente e exame NA ORGANIZAÇÃO DE QUEM
 * CHAMOU (nunca numa organização vinda do body), roda a "IA" e o motor de regras.
 */
export async function simulateArrival(db: Db, organizationId: string, actor: { id: string | null; name: string }, scenario = randomScenario(), receivedAt = new Date()) {
  const settings = await getOrgSettings(db, organizationId);
  const age = 25 + Math.floor(Math.random() * 60);
  const birth = new Date(); birth.setFullYear(birth.getFullYear() - age);
  const [patient] = await db.insert(patients).values({
    organizationId,
    code: `PAC-${String(10000 + Math.floor(Math.random() * 89999))}`,
    name: `${pick(FIRST)} ${pick(LAST)} ${pick(LAST)}`,
    birthDate: birth.toISOString().slice(0, 10),
    sex: Math.random() < 0.05 ? "Não informado" : Math.random() < 0.5 ? "F" : "M",
    history: Math.random() < 0.5 ? pick(["Hipertensão (demo)", "Diabetes tipo 2 (demo)", "Tabagismo (demo)"]) : null,
  }).returning();

  // Instância por chamada: o estado "IA online" é de cada organização, não global.
  const adapter = new DemoAiAdapter();
  adapter.online = settings.aiOnline;
  const { rows } = await db.execute<{ seq: string }>(sql`select nextval('exam_code_seq') as seq`);
  const code = `ECG-${String(rows[0].seq).padStart(6, "0")}`;
  const ai = await adapter.analyze({ id: code }, { scenario });
  const decision = classify(ai, settings.config);

  const [exam] = await db.insert(exams).values({
    organizationId,
    code,
    patientId: patient.id,
    unit: pick(UNITS),
    performedAt: new Date(receivedAt.getTime() - (2 + Math.random() * 8) * 60000),
    receivedAt,
    indication: Math.random() < 0.6 ? pick(["Dor torácica", "Palpitações", "Pré-operatório", "Síncope", "Dispneia"]) : null,
    symptoms: Math.random() < 0.4 ? pick(["Dor em aperto há 2h", "Tontura", "Cansaço aos esforços"]) : null,
    status: ai.analysis_status === "failed" ? "contingencia" : "aguardando_laudo",
    scenario,
    ai,
    decision,
  }).returning();

  const base = { organizationId, targetType: "exam", targetId: exam.id };
  await audit(db, { ...base, actorId: actor.id, actorName: actor.name, action: "ECG recebido" });
  await audit(db, { ...base, actorName: "ia", action: `Análise ${ai.analysis_status}`, detail: ai.model_version });
  await audit(db, { ...base, actorName: "motor-regras", action: `Prioridade ${decision.priority}`, detail: `${decision.rulesVersion}: ${decision.reason}` });
  return exam;
}
