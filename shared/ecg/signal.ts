import type { EcgSignal } from "./types";

export const LEADS = ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"] as const;

// Per-lead amplitude shaping of the synthetic PQRST complex: [P, Q, R, S, T]
const SHAPE: Record<string, number[]> = {
  I: [0.1, -0.05, 0.7, -0.1, 0.2], II: [0.15, -0.08, 1.1, -0.15, 0.3], III: [0.05, -0.05, 0.5, -0.2, 0.1],
  aVR: [-0.1, 0.05, -0.8, 0.1, -0.2], aVL: [0.05, -0.05, 0.3, -0.1, 0.1], aVF: [0.1, -0.06, 0.8, -0.15, 0.2],
  V1: [0.08, 0, 0.25, -0.9, -0.1], V2: [0.1, 0, 0.5, -1.2, 0.3], V3: [0.1, -0.05, 0.9, -0.8, 0.4],
  V4: [0.1, -0.1, 1.4, -0.4, 0.4], V5: [0.1, -0.1, 1.2, -0.2, 0.35], V6: [0.1, -0.08, 0.9, -0.1, 0.25],
};

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const g = (t: number, mu: number, sd: number) => Math.exp(-((t - mu) ** 2) / (2 * sd * sd));

/** Synthetic demonstration signal — NOT physiological data. */
export function syntheticEcg(seed: number, opts: { hr?: number; stElevation?: number; noisy?: boolean; sampleRate?: number } = {}): EcgSignal {
  const sampleRate = opts.sampleRate ?? 500;
  const durationSec = 10;
  const n = sampleRate * durationSec;
  const rand = rng(seed);
  const hr = opts.hr ?? 60 + Math.floor(rand() * 40);
  const rr = 60 / hr;
  const leads: Record<string, Float32Array> = {};
  const st = opts.stElevation ?? 0;
  for (const lead of LEADS) {
    const [P, Q, R, S, T] = SHAPE[lead];
    const arr = new Float32Array(n);
    const stLead = ["V2", "V3", "V4"].includes(lead) ? st : 0;
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const ph = (t % rr) / rr; // 0..1 within beat
      const x = ph * rr;
      let v = P * g(x, 0.12, 0.025) + Q * g(x, 0.2, 0.008) + R * g(x, 0.22, 0.009) + S * g(x, 0.245, 0.01) + T * g(x, 0.45, 0.045);
      if (stLead) v += stLead * (x > 0.26 && x < 0.42 ? 1 : g(x, 0.26, 0.01) + g(x, 0.42, 0.03));
      v += 0.02 * Math.sin(2 * Math.PI * 0.3 * t) + (rand() - 0.5) * 0.015;
      arr[i] = v;
    }
    leads[lead] = arr;
  }
  const artifacts: EcgSignal["artifacts"] = [];
  if (opts.noisy) {
    const lead = LEADS[Math.floor(rand() * 12)];
    const start = 3 + rand() * 4;
    const arr = leads[lead];
    for (let i = Math.floor(start * sampleRate); i < Math.floor((start + 1.5) * sampleRate); i++) arr[i] += (rand() - 0.5) * 0.6;
    artifacts.push({ lead, startSec: start, endSec: start + 1.5 });
  }
  return { sampleRate, durationSec, leads, artifacts, synthetic: true };
}

const signalCache = new Map<string, EcgSignal>();

/**
 * Sinal sintético determinístico de um exame: mesma semente (código) => mesmo
 * traçado em qualquer navegador. O cenário só ajusta a aparência da demonstração.
 */
export function signalForExam(code: string, scenario?: string): EcgSignal {
  let s = signalCache.get(code);
  if (!s) {
    const seed = [...code].reduce((a, c) => a * 31 + c.charCodeAt(0), 7);
    s = syntheticEcg(seed, { stElevation: scenario === "critical" ? 0.25 : 0, hr: scenario === "high" ? 125 : undefined, noisy: scenario === "poor" || seed % 5 === 0 });
    signalCache.set(code, s);
  }
  return s;
}
