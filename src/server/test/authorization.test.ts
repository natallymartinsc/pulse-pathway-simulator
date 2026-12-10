// @vitest-environment node
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { exams, orgSettings, users } from "../db/schema";
import { setup, type TestCtx } from "./helpers";

type Role = "DOCTOR" | "MANAGER" | "ADMIN";
const LOGIN: Record<Role, string> = { DOCTOR: "medica@alfa.test", MANAGER: "gestora@alfa.test", ADMIN: "admin@alfa.test" };

/**
 * MATRIZ DE AUTORIZAÇÃO (função). Cada linha: rota e o status esperado por perfil.
 * "ok" = 2xx. O mesmo quadro aparece na documentação (docs/seguranca/autorizacao.md).
 */
const MATRIX: { name: string; method: string; path: string; body?: unknown; expect: Record<Role, "ok" | 403> }[] = [
  { name: "ver central", method: "GET", path: "/central", expect: { DOCTOR: "ok", MANAGER: "ok", ADMIN: "ok" } },
  { name: "indicadores", method: "GET", path: "/metrics", expect: { DOCTOR: 403, MANAGER: "ok", ADMIN: "ok" } },
  { name: "ler configurações", method: "GET", path: "/settings", expect: { DOCTOR: 403, MANAGER: "ok", ADMIN: "ok" } },
  { name: "alterar estado da IA (demo)", method: "PUT", path: "/settings/ai", body: { aiOnline: true }, expect: { DOCTOR: 403, MANAGER: "ok", ADMIN: "ok" } },
  { name: "simular exame (demo)", method: "POST", path: "/demo/exams", body: {}, expect: { DOCTOR: 403, MANAGER: "ok", ADMIN: "ok" } },
  { name: "listar usuários", method: "GET", path: "/admin/users", expect: { DOCTOR: 403, MANAGER: 403, ADMIN: "ok" } },
  { name: "trilha de auditoria", method: "GET", path: "/admin/audit", expect: { DOCTOR: 403, MANAGER: 403, ADMIN: "ok" } },
];

describe("RBAC: matriz perfil x rota", () => {
  let t: TestCtx;
  const tokens = {} as Record<Role, string>;
  beforeAll(async () => {
    t = await setup();
    for (const role of Object.keys(LOGIN) as Role[]) tokens[role] = (await t.login(LOGIN[role])).token;
  });

  for (const row of MATRIX) {
    for (const role of Object.keys(LOGIN) as Role[]) {
      const expected = row.expect[role];
      it(`${role} -> ${row.name}: ${expected === "ok" ? "permitido" : "403"}`, async () => {
        const res = await t.call(row.method, row.path, { token: tokens[role], body: row.body });
        if (expected === "ok") expect(res.status).toBeLessThan(300);
        else expect(res.status).toBe(403);
      });
    }
  }

  it("ADMIN altera regras; MANAGER e DOCTOR recebem 403 e o banco NÃO muda", async () => {
    const before = (await t.call("GET", "/settings", { token: tokens.ADMIN })).json.config;
    const body = { slaMinutes: { ...before.slaMinutes, P0: 99 }, rules: before.rules.map((r: { minScore: number; priority: string }) => ({ minScore: r.minScore, priority: r.priority })) };
    for (const role of ["DOCTOR", "MANAGER"] as Role[]) expect((await t.call("PUT", "/settings", { token: tokens[role], body })).status).toBe(403);
    const [unchanged] = await t.db.select().from(orgSettings).where(eq(orgSettings.organizationId, t.alfa.org.id));
    expect(unchanged.config.slaMinutes.P0).toBe(before.slaMinutes.P0);

    const res = await t.call("PUT", "/settings", { token: tokens.ADMIN, body });
    expect(res.status).toBe(200);
    expect(res.json.config.slaMinutes.P0).toBe(99);
    expect(res.json.config.version).not.toBe(before.version); // versão recalculada no servidor
  });

  it("configurações: o cliente não consegue definir version nem regras novas", async () => {
    const before = (await t.call("GET", "/settings", { token: tokens.ADMIN })).json.config;
    const rules = before.rules.map((r: { minScore: number; priority: string }) => ({ minScore: r.minScore, priority: r.priority }));
    expect((await t.call("PUT", "/settings", { token: tokens.ADMIN, body: { slaMinutes: before.slaMinutes, rules, version: "hackeado" } })).status).toBe(400);
    expect((await t.call("PUT", "/settings", { token: tokens.ADMIN, body: { slaMinutes: before.slaMinutes, rules: [...rules, { minScore: 0, priority: "P0" }] } })).status).toBe(400);
  });

  it("ação desconhecida/sem permissão vira registro de auditoria", async () => {
    await t.call("GET", "/admin/users", { token: tokens.DOCTOR });
    const audit = (await t.call("GET", "/admin/audit", { token: tokens.ADMIN })).json.events;
    expect(audit.some((e: { action: string; detail: string }) => e.action === "Acesso negado" && e.detail.includes("/admin/users"))).toBe(true);
  });
});

describe("IDOR/BOLA e ownership em exames", () => {
  let t: TestCtx;
  let doctor: string, colleague: string, manager: string, admin: string, otherOrgDoctor: string;
  let examId: string;
  const openExam = async () => (await t.db.select().from(exams).where(eq(exams.organizationId, t.alfa.org.id))).find((e) => e.status === "aguardando_laudo" || e.status === "contingencia")!;

  beforeEach(async () => {
    t = await setup();
    [doctor, colleague, manager, admin, otherOrgDoctor] = await Promise.all(
      ["medica@alfa.test", "medico@alfa.test", "gestora@alfa.test", "admin@alfa.test", "medica@beta.test"].map(async (e) => (await t.login(e)).token),
    );
    examId = (await openExam()).id;
  });

  const snapshot = async (id: string) => (await t.db.select().from(exams).where(eq(exams.id, id)))[0];

  it("a listagem só traz exames da própria organização (filtro na consulta)", async () => {
    const res = await t.call("GET", "/central", { token: otherOrgDoctor });
    const alfaIds = new Set(t.alfa.exams.map((e) => e.id));
    expect(res.json.exams.length).toBe(t.beta.exams.length);
    expect(res.json.exams.some((e: { id: string }) => alfaIds.has(e.id))).toBe(false);
    expect(res.json.patients.every((p: { id: string }) => !t.alfa.exams.some((e) => e.patientId === p.id))).toBe(true);
  });

  it("ler exame de OUTRA organização trocando o ID na URL => 404 (não revela que existe)", async () => {
    const res = await t.call("GET", `/exams/${examId}`, { token: otherOrgDoctor });
    expect(res.status).toBe(404);
    const missing = await t.call("GET", `/exams/${crypto.randomUUID()}`, { token: otherOrgDoctor });
    expect({ ...res.json.error, requestId: 0 }).toEqual({ ...missing.json.error, requestId: 0 }); // indistinguível de inexistente
  });

  it("ID malformado => 400 (sem chegar ao banco)", async () => {
    expect((await t.call("GET", "/exams/1%20OR%201=1", { token: doctor })).status).toBe(400);
  });

  it("toda ação de escrita em exame de outra organização => 404 e o banco NÃO muda", async () => {
    const before = await snapshot(examId);
    const attempts: [string, string, unknown?][] = [
      ["POST", "assume"], ["POST", "release"], ["PUT", "report", { text: "invasão" }], ["POST", "finalize", { text: "invasão" }],
      ["POST", "sign"], ["POST", "priority", { priority: "P3", justification: "rebaixando exame alheio" }], ["POST", "ack"],
    ];
    for (const [method, action, body] of attempts) {
      const res = await t.call(method, `/exams/${examId}/${action}`, { token: otherOrgDoctor, body });
      expect(res.status, action).toBe(404);
    }
    expect(await snapshot(examId)).toEqual(before);
  });

  it("médico NÃO lauda, finaliza, assina nem libera exame assumido por colega (403) e o banco NÃO muda", async () => {
    expect((await t.call("POST", `/exams/${examId}/assume`, { token: doctor })).status).toBe(204);
    const before = await snapshot(examId);
    expect((await t.call("PUT", `/exams/${examId}/report`, { token: colleague, body: { text: "sobrescrevendo" } })).status).toBe(403);
    expect((await t.call("POST", `/exams/${examId}/finalize`, { token: colleague, body: { text: "sobrescrevendo" } })).status).toBe(403);
    expect((await t.call("POST", `/exams/${examId}/sign`, { token: colleague })).status).toBe(403);
    expect((await t.call("POST", `/exams/${examId}/release`, { token: colleague })).status).toBe(403);
    expect((await t.call("POST", `/exams/${examId}/assume`, { token: colleague })).status).toBe(409);
    expect(await snapshot(examId)).toEqual(before);
  });

  it("o dono conclui o fluxo completo: assumir -> rascunho -> finalizar -> assinar", async () => {
    expect((await t.call("POST", `/exams/${examId}/assume`, { token: doctor })).status).toBe(204);
    expect((await t.call("PUT", `/exams/${examId}/report`, { token: doctor, body: { text: "Ritmo sinusal" } })).status).toBe(204);
    expect((await t.call("POST", `/exams/${examId}/finalize`, { token: doctor, body: { text: "Ritmo sinusal" } })).status).toBe(204);
    expect((await t.call("POST", `/exams/${examId}/sign`, { token: doctor })).status).toBe(204);
    const after = await snapshot(examId);
    expect(after.status).toBe("assinado");
    expect(after.report?.signedAt).toBeTruthy();
  });

  it("não assina laudo que não foi finalizado (estado) => 409", async () => {
    await t.call("POST", `/exams/${examId}/assume`, { token: doctor });
    expect((await t.call("POST", `/exams/${examId}/sign`, { token: doctor })).status).toBe(409);
  });

  it("o dono do laudo vem do TOKEN: enviar outro 'assignedTo' no body é rejeitado", async () => {
    await t.call("POST", `/exams/${examId}/assume`, { token: doctor });
    const res = await t.call("PUT", `/exams/${examId}/report`, { token: colleague, body: { text: "x", assignedTo: "eu-mesmo" } });
    expect(res.status).toBe(400);
  });

  it("GESTÃO pode liberar exame de qualquer médico da organização (exams:reassign)", async () => {
    await t.call("POST", `/exams/${examId}/assume`, { token: doctor });
    expect((await t.call("POST", `/exams/${examId}/release`, { token: manager })).status).toBe(204);
    expect((await snapshot(examId)).assignedTo).toBeNull();
  });

  it("perfis administrativos NÃO laudam (least privilege): ADMIN e MANAGER recebem 403", async () => {
    await t.call("POST", `/exams/${examId}/assume`, { token: doctor });
    for (const token of [admin, manager]) {
      expect((await t.call("PUT", `/exams/${examId}/report`, { token, body: { text: "x" } })).status).toBe(403);
      expect((await t.call("POST", `/exams/${examId}/assume`, { token })).status).toBe(403);
    }
  });

  it("corrida: dois médicos assumem o mesmo exame ao mesmo tempo => só um consegue", async () => {
    const results = await Promise.all([
      t.call("POST", `/exams/${examId}/assume`, { token: doctor }),
      t.call("POST", `/exams/${examId}/assume`, { token: colleague }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
  });

  it("alteração manual de prioridade exige justificativa e fica auditada", async () => {
    expect((await t.call("POST", `/exams/${examId}/priority`, { token: doctor, body: { priority: "P0" } })).status).toBe(400);
    expect((await t.call("POST", `/exams/${examId}/priority`, { token: doctor, body: { priority: "P0", justification: "dor torácica típica" } })).status).toBe(204);
    const detail = await t.call("GET", `/exams/${examId}`, { token: doctor });
    expect(detail.json.audit.some((a: { action: string }) => a.action.includes("Prioridade alterada manualmente"))).toBe(true);
  });

  it("exame simulado é criado na organização de QUEM CHAMOU", async () => {
    const res = await t.call("POST", "/demo/exams", { token: manager, body: {} });
    const [row] = await t.db.select().from(exams).where(eq(exams.id, res.json.id));
    expect(row.organizationId).toBe(t.alfa.org.id);
    expect((await t.call("POST", "/demo/exams", { token: manager, body: { organizationId: t.beta.org.id } })).status).toBe(400);
  });
});

describe("Usuários: mass assignment e escalonamento de privilégio", () => {
  let t: TestCtx;
  beforeEach(async () => { t = await setup(); });

  it("usuário não consegue se promover a ADMIN pelo próprio perfil (400) e o banco NÃO muda", async () => {
    const { token, user } = await t.login("medica@alfa.test");
    for (const body of [{ name: "Médica", role: "ADMIN" }, { name: "Médica", organizationId: t.beta.org.id }, { name: "Médica", authzVersion: 99 }, { name: "Médica", status: "active" }]) {
      expect((await t.call("PATCH", "/users/me", { token, body })).status).toBe(400);
    }
    const [u] = await t.db.select().from(users).where(eq(users.id, user.id));
    expect(u.role).toBe("DOCTOR");
    expect(u.name).toBe("Médica Alfa");
  });

  it("usuário altera o próprio nome (campo permitido)", async () => {
    const { token } = await t.login("medica@alfa.test");
    const res = await t.call("PATCH", "/users/me", { token, body: { name: "Dra. Nova" } });
    expect(res.status).toBe(200);
    expect(res.json.user.name).toBe("Dra. Nova");
  });

  it("médico lendo perfil de colega pela URL => 404; o próprio => 200", async () => {
    const me = await t.login("medica@alfa.test");
    const colleague = await t.login("medico@alfa.test");
    expect((await t.call("GET", `/users/${colleague.user.id}`, { token: me.token })).status).toBe(404);
    expect((await t.call("GET", `/users/${me.user.id}`, { token: me.token })).status).toBe(200);
  });

  it("ADMIN de outra organização não lê nem altera usuários da Alfa (404) e o banco NÃO muda", async () => {
    const target = await t.login("medico@alfa.test");
    const { token } = await t.login("admin@beta.test");
    expect((await t.call("GET", `/users/${target.user.id}`, { token })).status).toBe(404);
    expect((await t.call("PATCH", `/admin/users/${target.user.id}`, { token, body: { role: "ADMIN" } })).status).toBe(404);
    const [u] = await t.db.select().from(users).where(eq(users.id, target.user.id));
    expect(u.role).toBe("DOCTOR");
  });

  it("ADMIN não altera o próprio papel/status", async () => {
    const { token, user } = await t.login("admin@alfa.test");
    expect((await t.call("PATCH", `/admin/users/${user.id}`, { token, body: { status: "disabled" } })).status).toBe(403);
  });

  it("criar usuário: organização vem do ADMIN, não do body", async () => {
    const { token } = await t.login("admin@alfa.test");
    const body = { email: "novo@alfa.test", name: "Novo Médico", role: "DOCTOR", password: "senha-inicial-longa-1" };
    expect((await t.call("POST", "/admin/users", { token, body: { ...body, organizationId: t.beta.org.id } })).status).toBe(400);
    const res = await t.call("POST", "/admin/users", { token, body });
    expect(res.status).toBe(201);
    const [u] = await t.db.select().from(users).where(eq(users.email, "novo@alfa.test"));
    expect(u.organizationId).toBe(t.alfa.org.id);
    expect((await t.call("POST", "/admin/users", { token, body })).status).toBe(409); // e-mail duplicado
  });

  it("listagem de usuários do ADMIN é limitada à organização e não expõe hash", async () => {
    const { token } = await t.login("admin@beta.test");
    const res = await t.call("GET", "/admin/users", { token });
    expect(res.json.users.map((u: { email: string }) => u.email).sort()).toEqual(["admin@beta.test", "medica@beta.test"]);
    expect(JSON.stringify(res.json)).not.toMatch(/hash|password/i);
  });

  it("auditoria é limitada à organização do ADMIN", async () => {
    await t.login("admin@alfa.test"); // gera evento de login na Alfa
    const { token } = await t.login("admin@beta.test");
    const events = (await t.call("GET", "/admin/audit", { token })).json.events as { actor: string }[];
    expect(events.some((e) => e.actor === "Admin Beta")).toBe(true);
    expect(events.some((e) => e.actor === "Admin Alfa")).toBe(false);
  });
});
