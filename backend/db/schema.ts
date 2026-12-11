import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgEnum, pgSequence, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { AiAnalysisResult, Priority, PriorityDecision } from "@shared/ecg/types";
import type { PriorityConfig } from "@shared/ecg/priority-engine";

/**
 * Schema em dialeto PostgreSQL. Localmente roda no PGlite (Postgres embarcado);
 * na AWS (RDS/Aurora) o mesmo schema funciona trocando só o driver.
 *
 * Decisões de segurança aqui:
 * - IDs UUID aleatórios. NÃO são mecanismo de autorização (apenas dificultam
 *   enumeração); a autorização é sempre verificada no backend.
 * - Toda tabela de negócio tem organization_id: é o "tenant". Toda consulta filtra por ele.
 * - Senhas e tokens só existem como HASH no banco.
 */

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const roleEnum = pgEnum("role", ["DOCTOR", "MANAGER", "ADMIN"]);
export const userStatusEnum = pgEnum("user_status", ["active", "disabled"]);
export const examStatusEnum = pgEnum("exam_status", [
  "recebido", "validando", "aguardando_ia", "contingencia", "aguardando_laudo", "em_laudo", "laudado", "assinado",
]);

// Sequência do banco para os códigos ECG-000181...: atômica, sem corrida entre criações simultâneas.
export const examCodeSeq = pgSequence("exam_code_seq", { startWith: 181 });

export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  ...timestamps,
});

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  email: text("email").notNull().unique(), // sempre minúsculo
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: roleEnum("role").notNull().default("DOCTOR"),
  status: userStatusEnum("status").notNull().default("active"),
  // Incrementado quando role/status/senha mudam: invalida na hora todos os access tokens antigos.
  authzVersion: integer("authz_version").notNull().default(1),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }).notNull().defaultNow(),
  ...timestamps,
}, (t) => [index("users_org_idx").on(t.organizationId)]);

/** Uma sessão = um login em um dispositivo. É a "família" dos refresh tokens. */
export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), // teto absoluto
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  revokedReason: text("revoked_reason"),
  userAgent: text("user_agent"),
  ip: text("ip"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

/** Refresh tokens rotativos. Guardamos SÓ o SHA-256: vazar o banco não vaza sessões. */
export const refreshTokens = pgTable("refresh_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  // Preenchido quando o token é trocado por um novo. Reapresentá-lo depois disso = REUSO = roubo provável.
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("refresh_tokens_session_idx").on(t.sessionId)]);

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const patients = pgTable("patients", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  code: text("code").notNull(),
  name: text("name").notNull(),
  birthDate: text("birth_date").notNull(),
  sex: text("sex").notNull(),
  history: text("history"),
  ...timestamps,
}, (t) => [index("patients_org_idx").on(t.organizationId)]);

export interface ManualPriority { priority: Priority; justification: string; by: string; byName: string; at: string }
export interface ExamReport { text: string; draft: boolean; finalizedAt?: string; signedAt?: string }
export interface CriticalAck { by: string; byName: string; at: string }

export const exams = pgTable("exams", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  // Código sequencial (ECG-000181) de propósito: facilita o teste de IDOR trocando o ID na URL.
  code: text("code").notNull().unique(),
  patientId: uuid("patient_id").notNull().references(() => patients.id),
  unit: text("unit").notNull(),
  performedAt: timestamp("performed_at", { withTimezone: true }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  indication: text("indication"),
  symptoms: text("symptoms"),
  status: examStatusEnum("status").notNull().default("recebido"),
  scenario: text("scenario").notNull(), // usado só para gerar o ECG sintético
  ai: jsonb("ai").$type<AiAnalysisResult>(),
  decision: jsonb("decision").$type<PriorityDecision>(),
  manualPriority: jsonb("manual_priority").$type<ManualPriority>(),
  // Dono do laudo. Base da verificação de ownership (quem pode escrever/assinar).
  assignedTo: uuid("assigned_to").references(() => users.id),
  report: jsonb("report").$type<ExamReport>(),
  reportedAt: timestamp("reported_at", { withTimezone: true }),
  criticalAck: jsonb("critical_ack").$type<CriticalAck>(),
  ...timestamps,
}, (t) => [index("exams_org_idx").on(t.organizationId), index("exams_patient_idx").on(t.patientId)]);

export const orgSettings = pgTable("org_settings", {
  organizationId: uuid("organization_id").primaryKey().references(() => organizations.id),
  config: jsonb("config").$type<PriorityConfig>().notNull(),
  aiOnline: boolean("ai_online").notNull().default(true),
  updatedBy: uuid("updated_by").references(() => users.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Trilha de auditoria. Append-only na aplicação: não há rota de update/delete. */
export const auditLogs = pgTable("audit_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").references(() => organizations.id),
  actorId: uuid("actor_id").references(() => users.id),
  actorName: text("actor_name").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type"),
  targetId: text("target_id"),
  detail: text("detail"),
  ip: text("ip"),
  at: timestamp("at", { withTimezone: true }).notNull().default(sql`now()`),
}, (t) => [index("audit_target_idx").on(t.targetType, t.targetId), index("audit_org_idx").on(t.organizationId)]);
