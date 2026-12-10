import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Nunca implementamos criptografia "na mão": só combinamos primitivas do Node.
 *
 * Tokens opacos (refresh, reset de senha) são 32 bytes aleatórios do CSPRNG.
 * Guardamos apenas o SHA-256 deles. Não é preciso Argon2 aqui: com 256 bits de
 * entropia, força bruta sobre o hash é inviável, e o SHA-256 permite busca
 * direta por índice (WHERE token_hash = ?).
 */
export const generateOpaqueToken = (): string => randomBytes(32).toString("base64url");

export const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

/** Comparação em tempo constante: evita vazar, pelo tempo de resposta, quantos caracteres coincidiram. */
export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}
