import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { basePriority, isOpen } from "@shared/ecg/priority-engine";
import type { Priority } from "@shared/ecg/types";
import { exams } from "../../db/schema";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import type { AppEnv } from "../../types";

/**
 * Indicadores agregados calculados NO SERVIDOR. Antes, a tela recebia todos os
 * exames e calculava no navegador: esconder a tela não protegeria os dados.
 * Agora quem não tem metrics:read recebe 403 e nenhum número.
 */
export function metricsRoutes() {
  const r = new Hono<AppEnv>();

  r.get("/", authenticate, authorize("metrics:read"), async (c) => {
    const rows = await c.get("deps").db.select().from(exams).where(eq(exams.organizationId, c.get("auth").organizationId));
    const list = rows.map((e) => ({
      ...e,
      receivedAt: e.receivedAt.getTime(),
      reportedAt: e.reportedAt?.getTime(),
      manualPriority: e.manualPriority ?? undefined,
      decision: e.decision ?? undefined,
    }));
    const done = list.filter((e) => e.reportedAt);
    const wait = (xs: typeof done) => (xs.length ? xs.reduce((s, e) => s + (e.reportedAt! - e.receivedAt), 0) / xs.length : 0);

    const byPriority = (["P0", "P1", "P2", "P3", "NC"] as Priority[]).map((p) => {
      const all = list.filter((e) => basePriority(e) === p);
      const completed = all.filter((e) => e.reportedAt);
      return { priority: p, open: all.length - completed.length, completed: completed.length, avgWaitMinutes: Math.round(wait(completed) / 60000) };
    });

    const daily = Array.from({ length: 7 }, (_, i) => {
      const start = new Date(); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - 6 + i);
      const s = start.getTime(); const end = s + 86_400_000;
      return { day: s, received: list.filter((e) => e.receivedAt >= s && e.receivedAt < end).length, completed: done.filter((e) => e.reportedAt! >= s && e.reportedAt! < end).length };
    });

    return c.json({
      total: list.length,
      completed: done.length,
      avgWaitMs: wait(done),
      queueLength: list.filter((e) => isOpen(e)).length,
      aiAnalyzed: list.filter((e) => e.ai).length,
      aiFailures: list.filter((e) => e.ai && e.ai.analysis_status !== "completed").length,
      poorSignal: list.filter((e) => e.ai && e.ai.signal_quality !== "adequate").length,
      divergence: list.filter((e) => e.manualPriority && e.decision && e.manualPriority.priority !== e.decision.priority).length,
      byPriority,
      daily,
    });
  });

  return r;
}
