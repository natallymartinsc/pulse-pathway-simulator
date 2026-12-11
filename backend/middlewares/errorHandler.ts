import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { AppError } from "../lib/errors";
import { logger } from "../lib/logger";
import type { AppEnv } from "../types";

/**
 * errorHandler: ponto ÚNICO que transforma exceções em respostas HTTP.
 *
 * - Erros esperados (AppError) viram { error: { code, message, details } }.
 * - Erros inesperados viram 500 GENÉRICO: stack trace, SQL e caminhos de
 *   arquivo ficam só no log do servidor (expor isso ajuda o atacante a mapear a app).
 * - Como o Hono aguarda os handlers async, um `throw` dentro de qualquer handler
 *   ou middleware assíncrono cai aqui: não há promise rejeitada "solta".
 */
export function errorHandler(err: Error, c: Context<AppEnv>) {
  const requestId = c.get("requestId");

  if (err instanceof AppError) {
    if (err.status === 429) {
      const retry = (err.details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds;
      if (retry) c.header("Retry-After", String(retry));
    }
    return c.json({ error: { code: err.code, message: err.message, details: err.details, requestId } }, err.status);
  }

  if (err instanceof HTTPException) {
    // Ex.: bodyLimit devolve 413.
    return c.json({ error: { code: "HTTP_ERROR", message: err.message || "Requisição inválida.", requestId } }, err.status);
  }

  logger.error("unhandled_error", { requestId, path: new URL(c.req.url).pathname, error: err });
  return c.json({ error: { code: "INTERNAL_ERROR", message: "Erro interno. Tente novamente.", requestId } }, 500);
}
