import { describe, expect, it } from "vitest";
import { classify, effectivePriority, sortQueue } from "./priority-engine";
import type { AiAnalysisResult, Exam } from "./types";

const ai = (o: Partial<AiAnalysisResult>): AiAnalysisResult => ({
  exam_id: "x", analysis_status: "completed", model_version: "m", signal_quality: "adequate", findings: [], analyzed_at: "", ...o,
});
const exam = (o: Partial<Exam>): Exam => ({
  id: "E", patientId: "p", unit: "u", performedAt: 0, receivedAt: 0, status: "aguardando_laudo", audit: [], demo: true, ...o,
});

describe("priority engine", () => {
  it("critical finding above threshold is P0", () => {
    expect(classify(ai({ findings: [{ code: "STE_SUSPECT", label: "ST", score: 0.93 }] })).priority).toBe("P0");
  });
  it("no findings is routine P3, not normal", () => {
    const d = classify(ai({}));
    expect(d.priority).toBe("P3");
    expect(d.reason).toContain("não implica exame normal");
  });
  it("failed analysis or poor quality goes unclassified", () => {
    expect(classify(ai({ analysis_status: "failed" })).priority).toBe("NC");
    expect(classify(ai({ signal_quality: "poor" })).priority).toBe("NC");
  });
  it("new P0 sorts above older lower priorities", () => {
    const now = 60 * 60000;
    const old = exam({ id: "old", receivedAt: now - 50 * 60000, decision: { priority: "P2", rulesVersion: "", reason: "", slaMinutes: 120 } });
    const crit = exam({ id: "new", receivedAt: now, decision: { priority: "P0", rulesVersion: "", reason: "", slaMinutes: 10 } });
    expect(sortQueue([old, crit], now).map((e) => e.id)).toEqual(["new", "old"]);
  });
  it("P3 waiting past its 480 min SLA escalates to P2", () => {
    const e = exam({ receivedAt: 0, decision: { priority: "P3", rulesVersion: "", reason: "", slaMinutes: 480 } });
    expect(effectivePriority(e, 481 * 60000)).toEqual({ priority: "P2", escalated: true });
  });
});
