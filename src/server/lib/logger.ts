/**
 * Logger mínimo com REDAÇÃO de campos sensíveis.
 *
 * Regra: senha, token, cookie e header Authorization nunca chegam ao log, nem
 * por acidente (ex.: alguém loga o body inteiro de um login). Em produção os
 * logs saem em JSON (uma linha por evento), formato que o CloudWatch indexa.
 */
const SENSITIVE = /pass(word)?|token|secret|authorization|cookie|refresh|hash/i;

function redact(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value !== "object") return value;
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack };
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, SENSITIVE.test(k) ? "[REDACTED]" : redact(v, depth + 1)]),
  );
}

type Level = "debug" | "info" | "warn" | "error";
const silent = () => process.env["NODE_ENV"] === "test" && !process.env["DEBUG_LOGS"];

function write(level: Level, msg: string, meta?: Record<string, unknown>) {
  if (silent()) return;
  const line = { level, msg, at: new Date().toISOString(), ...(meta ? (redact(meta) as object) : {}) };
  (level === "error" ? console.error : console.log)(JSON.stringify(line));
}

export const logger = {
  debug: (msg: string, meta?: Record<string, unknown>) => write("debug", msg, meta),
  info: (msg: string, meta?: Record<string, unknown>) => write("info", msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => write("warn", msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => write("error", msg, meta),
};
