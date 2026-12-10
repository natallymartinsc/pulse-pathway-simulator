import { randomUUID } from "node:crypto";
import { errors, jwtVerify, SignJWT, type JWTPayload } from "jose";
import type { Env } from "../config/env";
import { Unauthorized } from "../lib/errors";

/**
 * ACCESS TOKEN (JWT) — curta duração, enviado em `Authorization: Bearer`.
 *
 * Três operações que NÃO são a mesma coisa:
 * - ASSINAR (sign): o servidor calcula HMAC-SHA256(header.payload, segredo) e
 *   anexa como 3ª parte do token. Só quem tem o segredo consegue produzir isso.
 * - DECODIFICAR (decode): ler o payload (é só Base64URL!). QUALQUER pessoa
 *   consegue, inclusive no jwt.io. Decodificar NÃO prova nada.
 * - VERIFICAR (verify): recalcular a assinatura com o segredo e comparar, além
 *   de checar algoritmo, expiração, issuer, audience... Só depois disso o
 *   conteúdo é confiável. Nunca use dados de um token apenas decodificado.
 */

const ALGORITHM = "HS256";

export interface AccessClaims {
  sub: string; // id do usuário
  sid: string; // id da sessão (permite revogar a sessão e matar o token)
  org: string; // organização (tenant)
  role: string; // informativo para a UI; o backend relê o papel do banco
  ver: number; // authzVersion do usuário no momento da emissão
}

const key = (env: Env) => new TextEncoder().encode(env.JWT_ACCESS_SECRET);

export async function signAccessToken(env: Env, claims: AccessClaims): Promise<{ token: string; expiresIn: number }> {
  const token = await new SignJWT({ sid: claims.sid, org: claims.org, role: claims.role, ver: claims.ver })
    .setProtectedHeader({ alg: ALGORITHM, typ: "JWT" })
    .setSubject(claims.sub)
    .setIssuer(env.JWT_ISSUER)
    .setAudience(env.JWT_AUDIENCE)
    .setIssuedAt()
    .setNotBefore("0s")
    .setJti(randomUUID())
    .setExpirationTime(`${env.ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(key(env));
  return { token, expiresIn: env.ACCESS_TOKEN_TTL_SECONDS };
}

export async function verifyAccessToken(env: Env, token: string): Promise<AccessClaims> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, key(env), {
      // ALLOWLIST de algoritmo. Bloqueia o ataque "alg: none" e a confusão
      // RS256→HS256 (token assinado com a chave pública usada como segredo).
      algorithms: [ALGORITHM],
      issuer: env.JWT_ISSUER, // emitido por NÓS
      audience: env.JWT_AUDIENCE, // emitido PARA esta aplicação
      requiredClaims: ["sub", "exp", "iat", "nbf", "jti"],
      clockTolerance: 5, // segundos de tolerância para relógios levemente dessincronizados
    }));
  } catch (error) {
    // Expirado é um caso "normal" (o cliente renova); o resto é token inválido/adulterado.
    if (error instanceof errors.JWTExpired) throw Unauthorized("TOKEN_EXPIRED", "Sessão expirada.");
    throw Unauthorized("TOKEN_INVALID", "Token inválido.");
  }

  const { sub, sid, org, role, ver } = payload as JWTPayload & Partial<AccessClaims>;
  if (typeof sub !== "string" || typeof sid !== "string" || typeof org !== "string" || typeof role !== "string" || typeof ver !== "number") {
    throw Unauthorized("TOKEN_INVALID", "Token inválido.");
  }
  return { sub, sid, org, role, ver };
}
