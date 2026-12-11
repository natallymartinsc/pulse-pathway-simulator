import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { orgSettings } from "../../db/schema";
import { audit } from "../../lib/audit";
import { BadRequest } from "../../lib/errors";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { valid, validateRequest } from "../../middlewares/validateRequest";
import type { AppEnv } from "../../types";
import { getOrgSettings } from "../exams/exams.service";

const Priority = z.enum(["P0", "P1", "P2", "P3", "NC"]);
const Minutes = z.number().int().min(1).max(10_080);

/**
 * O cliente envia SÓ o que pode mudar (prazos e limiares/prioridades de regras
 * existentes). `version`, `findingCode` e `organizationId` não fazem parte do
 * schema: a versão é calculada no servidor e a organização vem do token.
 */
const SettingsBody = z.object({
  slaMinutes: z.object({ P0: Minutes, P1: Minutes, P2: Minutes, P3: Minutes, NC: Minutes }).strict(),
  rules: z.array(z.object({ minScore: z.number().min(0).max(1), priority: Priority }).strict()).max(100),
}).strict();

const AiBody = z.object({ aiOnline: z.boolean() }).strict();

const bump = (version: string) => version.replace(/(\d+)$/, (n) => String(Number(n) + 1));

export function settingsRoutes() {
  const r = new Hono<AppEnv>();
  r.use("*", authenticate);

  r.get("/", authorize("settings:read"), async (c) => {
    const s = await getOrgSettings(c.get("deps").db, c.get("auth").organizationId);
    return c.json({ config: s.config, aiOnline: s.aiOnline });
  });

  r.put("/", authorize("settings:write"), validateRequest({ json: SettingsBody }), async (c) => {
    const { db } = c.get("deps");
    const auth = c.get("auth");
    const body = valid(c, "json", SettingsBody);
    const current = await getOrgSettings(db, auth.organizationId);
    if (body.rules.length !== current.config.rules.length) throw BadRequest("Número de regras não confere com a configuração atual.");

    const config = {
      ...current.config,
      version: bump(current.config.version),
      slaMinutes: body.slaMinutes,
      rules: current.config.rules.map((rule, i) => ({ ...rule, minScore: body.rules[i].minScore, priority: body.rules[i].priority })),
    };
    await db.update(orgSettings).set({ config, updatedBy: auth.id, updatedAt: sql`now()` }).where(eq(orgSettings.organizationId, auth.organizationId));
    await audit(db, { organizationId: auth.organizationId, actorId: auth.id, actorName: auth.name, action: "Regras de priorização alteradas", targetType: "settings", detail: config.version, ip: c.get("ip") });
    return c.json({ config, aiOnline: current.aiOnline });
  });

  // Simular indisponibilidade da IA: recurso de demonstração (gestão/admin).
  r.put("/ai", authorize("demo:simulate"), validateRequest({ json: AiBody }), async (c) => {
    const { db } = c.get("deps");
    const auth = c.get("auth");
    const { aiOnline } = valid(c, "json", AiBody);
    await db.update(orgSettings).set({ aiOnline, updatedBy: auth.id, updatedAt: sql`now()` }).where(eq(orgSettings.organizationId, auth.organizationId));
    await audit(db, { organizationId: auth.organizationId, actorId: auth.id, actorName: auth.name, action: aiOnline ? "Serviço de IA reconectado (demo)" : "Indisponibilidade de IA simulada (demo)", targetType: "settings", ip: c.get("ip") });
    return c.json({ aiOnline });
  });

  return r;
}
