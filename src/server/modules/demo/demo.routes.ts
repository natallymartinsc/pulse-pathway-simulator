import { Hono } from "hono";
import { z } from "zod";
import { authenticate } from "../../middlewares/authenticate";
import { authorize } from "../../middlewares/authorize";
import { valid, validateRequest } from "../../middlewares/validateRequest";
import type { AppEnv } from "../../types";
import { simulateArrival } from "../exams/exams.service";

const Body = z.object({ scenario: z.enum(["critical", "high", "mid", "routine", "poor", "fail"]).optional() }).strict();

/** Simula a chegada de um ECG sintético na organização de quem chamou. */
export function demoRoutes() {
  const r = new Hono<AppEnv>();
  r.post("/exams", authenticate, authorize("demo:simulate"), validateRequest({ json: Body }), async (c) => {
    const auth = c.get("auth");
    const exam = await simulateArrival(c.get("deps").db, auth.organizationId, { id: auth.id, name: auth.name }, valid(c, "json", Body).scenario);
    return c.json({ id: exam.id, code: exam.code }, 201);
  });
  return r;
}
