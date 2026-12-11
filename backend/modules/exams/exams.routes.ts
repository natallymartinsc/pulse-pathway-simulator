import { Hono, type Context } from "hono";
import { z } from "zod";
import { authenticate } from "../../middlewares/authenticate";
import { authorize, authorizeAny, authorizeResource } from "../../middlewares/authorize";
import { valid, validateRequest } from "../../middlewares/validateRequest";
import type { AppEnv } from "../../types";
import * as service from "./exams.service";

/**
 * Rotas de exames. Ordem de cada rota (a ordem importa):
 *   authenticate -> authorize(permissão) -> validateRequest -> authorizeResource(objeto) -> handler
 *
 * Duas camadas de autorização:
 * 1. Função (RBAC): "este PERFIL pode laudar?"  -> authorize("reports:write")
 * 2. Objeto (BOLA): "este USUÁRIO pode laudar ESTE exame?" -> escopo da organização
 *    + condição de dono dentro do UPDATE (ver exams.service.ts).
 * Só a camada 1 deixaria qualquer médico laudar o exame de outro (IDOR).
 */
type ExamRow = NonNullable<Awaited<ReturnType<typeof service.findExamInScope>>>;

const IdParams = z.object({ id: z.string().uuid() }).strict();
const ReportBody = z.object({ text: z.string().trim().min(1).max(20_000) }).strict();
const PriorityBody = z.object({ priority: z.enum(["P0", "P1", "P2", "P3", "NC"]), justification: z.string().trim().min(5).max(500) }).strict();

export function examsRoutes() {
  const r = new Hono<AppEnv>();
  // Autenticação só nos caminhos deste módulo (ele é montado na raiz /api).
  r.use("/central", authenticate);
  r.use("/exams/*", authenticate);

  // Visão da central (fila, dashboard, laudos, pacientes): sempre limitada à organização do usuário.
  r.get("/central", authorize("exams:read", "patients:read"), async (c) => c.json(await service.listCentral(c.get("deps").db, c.get("auth"))));

  const inScope = authorizeResource((c) => service.findExamInScope(c.get("deps").db, c.get("auth"), valid(c, "params", IdParams).id));

  r.get("/exams/:id", authorize("exams:read"), validateRequest({ params: IdParams }), inScope, async (c) =>
    c.json(await service.getExamDetail(c.get("deps").db, c.get("auth"), c.get("resource") as ExamRow)),
  );

  const id = (c: Context<AppEnv>) => valid(c, "params", IdParams).id;

  r.post("/exams/:id/assume", authorize("exams:assign"), validateRequest({ params: IdParams }), async (c) => {
    await service.assume(c.get("deps").db, c.get("auth"), id(c), c.get("ip"));
    return c.body(null, 204);
  });

  // Dono (exams:assign) ou gestão (exams:reassign). A regra fina fica no service.
  r.post("/exams/:id/release", authorizeAny("exams:assign", "exams:reassign"), validateRequest({ params: IdParams }), async (c) => {
    await service.release(c.get("deps").db, c.get("auth"), id(c), c.get("ip"));
    return c.body(null, 204);
  });

  r.put("/exams/:id/report", authorize("reports:write"), validateRequest({ params: IdParams, json: ReportBody }), async (c) => {
    await service.saveReport(c.get("deps").db, c.get("auth"), id(c), valid(c, "json", ReportBody).text, false, c.get("ip"));
    return c.body(null, 204);
  });

  r.post("/exams/:id/finalize", authorize("reports:write"), validateRequest({ params: IdParams, json: ReportBody }), async (c) => {
    await service.saveReport(c.get("deps").db, c.get("auth"), id(c), valid(c, "json", ReportBody).text, true, c.get("ip"));
    return c.body(null, 204);
  });

  r.post("/exams/:id/sign", authorize("reports:sign"), validateRequest({ params: IdParams }), async (c) => {
    await service.sign(c.get("deps").db, c.get("auth"), id(c), c.get("ip"));
    return c.body(null, 204);
  });

  r.post("/exams/:id/priority", authorize("priority:override"), validateRequest({ params: IdParams, json: PriorityBody }), async (c) => {
    const { priority, justification } = valid(c, "json", PriorityBody);
    await service.overridePriority(c.get("deps").db, c.get("auth"), id(c), priority, justification, c.get("ip"));
    return c.body(null, 204);
  });

  r.post("/exams/:id/ack", authorize("exams:ack"), validateRequest({ params: IdParams }), async (c) => {
    await service.acknowledgeCritical(c.get("deps").db, c.get("auth"), id(c), c.get("ip"));
    return c.body(null, 204);
  });

  return r;
}
