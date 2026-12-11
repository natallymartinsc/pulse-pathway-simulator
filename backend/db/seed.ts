import { eq, sql } from "drizzle-orm";
import { DEFAULT_CONFIG } from "@shared/ecg/priority-engine";
import { hashPassword } from "../auth/password";
import type { Role } from "../auth/permissions";
import { simulateArrival } from "../modules/exams/exams.service";
import type { Db } from "./client";
import { exams, organizations, orgSettings, users } from "./schema";

export interface SeedUser {
  email: string;
  name: string;
  role: Role;
  status?: "active" | "disabled";
}

/**
 * Cria uma organização com usuários, configuração e exames sintéticos.
 * Usado pelo script `npm run db:seed` e pelos testes automatizados.
 * Nenhum dado aqui é real: nomes e exames são fictícios.
 */
export async function seedOrganization(db: Db, opts: { name: string; users: SeedUser[]; password: string; exams?: number }) {
  const [org] = await db.insert(organizations).values({ name: opts.name }).returning();
  await db.insert(orgSettings).values({ organizationId: org.id, config: DEFAULT_CONFIG, aiOnline: true });

  const passwordHash = await hashPassword(opts.password); // mesmo hash para todos: só no seed local
  const created = await db.insert(users).values(
    opts.users.map((u) => ({ organizationId: org.id, email: u.email.toLowerCase(), name: u.name, role: u.role, status: u.status ?? "active", passwordHash })),
  ).returning();
  const byEmail = Object.fromEntries(created.map((u) => [u.email, u]));

  const examRows = [];
  for (let i = 0; i < (opts.exams ?? 0); i++) {
    const receivedAt = new Date(Date.now() - i * 7 * 60_000);
    examRows.push(await simulateArrival(db, org.id, { id: null, name: "integração" }, undefined, receivedAt));
  }
  return { org, users: byEmail, exams: examRows };
}

/** Dados de demonstração locais: duas organizações para testar o isolamento entre elas. */
export async function seedDemo(db: Db, password: string) {
  const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(organizations);
  if (count > 0) {
    throw new Error("O banco já tem dados. O seed não sobrescreve nada. Para recomeçar, apague a pasta do PGLITE_DATA_DIR manualmente.");
  }

  const a = await seedOrganization(db, {
    name: "Central de Laudos Alfa (demo)",
    password,
    exams: 24,
    users: [
      { email: "medica@ufcspa.edu.br", name: "Dra. Helena Duarte", role: "DOCTOR" },
      { email: "medico@ufcspa.edu.br", name: "Dr. Rafael Lima", role: "DOCTOR" },
      { email: "gestora@ufcspa.edu.br", name: "Marta Gestora", role: "MANAGER" },
      { email: "admin@ufcspa.edu.br", name: "Admin Alfa", role: "ADMIN" },
      { email: "inativo@ufcspa.edu.br", name: "Usuário Desativado", role: "DOCTOR", status: "disabled" },
    ],
  });
  const b = await seedOrganization(db, {
    name: "Central de Laudos Beta (demo)",
    password,
    exams: 8,
    users: [
      // E-mail é único no sistema todo: a 2ª organização usa o sufixo ".beta".
      { email: "medica.beta@ufcspa.edu.br", name: "Dra. Beatriz Souza", role: "DOCTOR" },
      { email: "admin.beta@ufcspa.edu.br", name: "Admin Beta", role: "ADMIN" },
    ],
  });

  // Alguns exames já laudados, para o histórico e as métricas terem conteúdo.
  const doctor = a.users["medica@ufcspa.edu.br"];
  for (const exam of a.exams.slice(-6)) {
    await db.update(exams).set({
      assignedTo: doctor.id,
      status: "laudado",
      reportedAt: new Date(exam.receivedAt.getTime() + 25 * 60_000),
      report: { text: "Ritmo sinusal. Sem alterações agudas. (laudo fictício de demonstração)", draft: false, finalizedAt: new Date().toISOString() },
    }).where(eq(exams.id, exam.id));
  }
  return { a, b };
}
