/**
 * Erros de domínio com status HTTP e um código estável.
 *
 * O frontend reage ao `code` (ex.: TOKEN_EXPIRED => tenta refresh), nunca à
 * mensagem. A mensagem é genérica de propósito: detalhes internos ficam no log.
 *
 * Quando usar cada status em autenticação/autorização:
 * - 401: não sei QUEM você é (sem token, token inválido/expirado, sessão revogada).
 * - 403: sei quem você é, mas você NÃO PODE fazer isso (falta permissão/perfil).
 * - 404: o recurso não existe OU existe em outro escopo (outra organização).
 *        Responder 404 em vez de 403 esconde a existência do registro e evita
 *        que alguém enumere IDs de terceiros.
 */
export class AppError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const Unauthorized = (code = "UNAUTHENTICATED", message = "Autenticação necessária.") => new AppError(401, code, message);
export const Forbidden = (message = "Você não tem permissão para esta ação.") => new AppError(403, "FORBIDDEN", message);
export const NotFound = (message = "Recurso não encontrado.") => new AppError(404, "NOT_FOUND", message);
export const Conflict = (message: string) => new AppError(409, "CONFLICT", message);
export const BadRequest = (message: string, details?: unknown) => new AppError(400, "VALIDATION_ERROR", message, details);
export const TooManyRequests = (retryAfterSeconds: number) =>
  new AppError(429, "RATE_LIMITED", "Muitas tentativas. Tente novamente mais tarde.", { retryAfterSeconds });
